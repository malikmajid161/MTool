import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import type { Manifest } from "./manifest.ts";

export interface Environment {
  baseUrl: string;
  databaseUrl: string;
  /** Every line the app has printed. */
  logs: string[];
  reset(): Promise<void>;
  stop(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer().once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

function launch(command: string[], root: string, env: Record<string, string>): ChildProcess {
  const [program, ...args] = command as [string, ...string[]];
  return spawn(program === "node" ? process.execPath : program, args, { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
}

const exited = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

async function pgCtlPath(): Promise<string> {
  const { pg_ctl } = (await import(`@embedded-postgres/${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`)) as { pg_ctl: string };
  return pg_ctl;
}

/** Runs PostgreSQL's own control tool. Nothing is piped, because the started server would keep the pipe open. */
export async function pgCtl(args: string[], user: { uid?: number } = {}): Promise<boolean> {
  try {
    const child = spawn(await pgCtlPath(), args, { stdio: "ignore", windowsHide: true, ...user });
    return (await new Promise((done, fail) => child.once("error", fail).once("exit", done))) === 0;
  } catch { return false; }
}
export const stopArgs = (data: string, mode: "fast" | "immediate" = "fast") => ["stop", "-D", data, "-m", mode, "-w", "-t", "15"];
export const startArgs = (data: string, port: number, log: string) => ["start", "-D", data, "-l", log, "-o", `-p ${port}`, "-w", "-t", "30"];

/** Servers that pg_ctl started do not end with this program, so they are stopped when it ends. */
const detached = new Map<string, string>();
process.once("exit", () => { for (const [data, tool] of detached) spawnSync(tool, stopArgs(data, "immediate"), { stdio: "ignore", windowsHide: true }); });

const why = (error: unknown, log: string) => {
  const line = log.split(/\r?\n/).findLast((l) => /FATAL|ERROR|not permitted|could not/i.test(l)) ?? log.trim().split(/\r?\n/).at(-1);
  return new Error(`PostgreSQL did not start: ${line || (error as Error | undefined)?.message || "it gave no reason"}`);
};

/** Starts a disposable PostgreSQL and the app. stop() removes both. */
export async function startEnvironment(manifest: Manifest, buildId: string, root: string): Promise<Environment> {
  const build = manifest.builds.find((b) => b.id === buildId);
  if (!build) throw new Error(`Unknown build "${buildId}"`);

  const directory = await mkdtemp(join(tmpdir(), "mtool-"));
  const isRoot = process.getuid?.() === 0;
  // PostgreSQL refuses to run as root, so its own user must be able to enter this folder.
  if (isRoot) await chmod(directory, 0o711);
  const dbPort = await freePort();
  const data = join(directory, "db");
  // On Windows the server refuses to run for an administrator. pg_ctl gives up those rights first.
  const byPgCtl = process.platform === "win32";
  let log = "";
  const postgres = new EmbeddedPostgres({
    databaseDir: data, user: "mtool", password: "mtool", port: dbPort, persistent: true,
    createPostgresUser: isRoot, initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: (m) => { log += `${String(m)}\n`; }, onError: (m) => { log += `${String(m)}\n`; },
  });
  let app: ChildProcess | undefined;
  let databaseStarted = false;

  const stop = async () => {
    if (app && !exited(app)) {
      const closed = new Promise((resolve) => app!.once("exit", resolve));
      app.kill();
      await Promise.race([closed, sleep(5000)]);
      if (!exited(app)) app.kill("SIGKILL");
    }
    if (byPgCtl) {
      if (detached.has(data) && (await pgCtl(stopArgs(data)) || await pgCtl(stopArgs(data, "immediate")))) detached.delete(data);
    } else if (databaseStarted) {
      // After an early end the library must not wait for an exit that has already happened.
      const server = postgres as unknown as { process?: ChildProcess };
      if (server.process && exited(server.process)) server.process = undefined;
      await Promise.race([postgres.stop(), sleep(15_000, undefined, { ref: false })]);
    }
    // Windows releases the files of a stopped program with a delay. The wait grows and ends after about 20 seconds.
    await rm(directory, { recursive: true, force: true, maxRetries: 13, retryDelay: 200 });
  };

  try {
    try {
      await postgres.initialise();
      databaseStarted = true;
      if (byPgCtl) {
        const tool = await pgCtlPath();
        detached.set(data, tool);
        if (!(await pgCtl(startArgs(data, dbPort, join(directory, "log.txt"))))) {
          log += await readFile(join(directory, "log.txt"), "utf8").catch(() => "");
          throw undefined;
        }
      } else await postgres.start();
    } catch (error) { throw why(error, log); }
    const admin = new pg.Client({ connectionString: `postgres://mtool:mtool@127.0.0.1:${dbPort}/postgres` });
    await admin.connect();
    try { await admin.query("CREATE DATABASE shop"); } finally { await admin.end(); }
    const databaseUrl = `postgres://mtool:mtool@127.0.0.1:${dbPort}/shop`;

    const reset = async () => {
      const child = launch(manifest.reset, root, { DATABASE_URL: databaseUrl });
      let output = "";
      child.stdout!.on("data", (d) => (output += d));
      child.stderr!.on("data", (d) => (output += d));
      const code = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));
      if (code !== 0) throw new Error(`Reset command failed with code ${code}: ${output.trim().slice(-500)}`);
    };
    await reset();

    const port = await freePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const logs: string[] = [];
    app = launch(manifest.app.start, root, { ...build.env, PORT: String(port), DATABASE_URL: databaseUrl });
    let startError: Error | undefined;
    app.once("error", (e) => (startError = e));
    for (const stream of [app.stdout!, app.stderr!]) {
      let rest = "";
      stream.setEncoding("utf8").on("data", (chunk: string) => {
        const lines = (rest + chunk).split(/\r?\n/);
        rest = lines.pop()!;
        logs.push(...lines);
      });
    }

    const deadline = Date.now() + 15_000;
    while (true) {
      if (startError || exited(app)) throw new Error(`App did not start: ${startError?.message ?? logs.find((l) => /^\w*error:/i.test(l)) ?? logs.at(-1) ?? "it exited without output"}`);
      const ready = await fetch(baseUrl + manifest.app.ready_path).then((r) => r.ok, () => false);
      if (ready) break;
      if (Date.now() > deadline) throw new Error(`App did not answer at ${manifest.app.ready_path} within 15 seconds`);
      await sleep(100);
    }
    return { baseUrl, databaseUrl, logs, reset, stop };
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  }
}
