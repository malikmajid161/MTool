import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import net from "node:net";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import type { Manifest } from "./manifest.ts";
import { startPage } from "./page-server.ts";
import { HOME, PROJECT } from "./project.ts";
import { runSql, takeSnapshot } from "./snapshot.ts";

export interface Environment {
  baseUrl: string;
  databaseUrl: string;
  /** Every line the app has printed. */
  logs: string[];
  reset(): Promise<void>;
  stop(): Promise<void>;
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer().once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

/** npm and npx are scripts. Running them through Node needs no shell on any system. */
export function program(command: string[]): [string, string[]] {
  const [name, ...args] = command as [string, ...string[]];
  if (name === "node") return [process.execPath, args];
  if (name === "npm" || name === "npx") {
    const places = [process.env.npm_execpath && dirname(process.env.npm_execpath), join(dirname(process.execPath), "node_modules", "npm", "bin"), join(dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin")];
    const script = places.map((p) => p && join(p, `${name}-cli.js`)).find((p) => p && existsSync(p));
    if (script) return [process.execPath, [script, ...args]];
  }
  return [name, args];
}

/** The project's own Python knows its packages. */
export function withPython(command: string[], folder: string): string[] {
  if (!/^python3?$/.test(command[0]!)) return command;
  const own = [".venv", "venv", "env"].map((d) => join(folder, d, process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python")).find((p) => existsSync(p));
  return own ? [own, ...command.slice(1)] : command;
}

/** Commands such as "npm start" begin further programs. On Linux and macOS a group of their own lets all of them be stopped. */
const running = new Set<ChildProcess>();
const ownGroup = process.platform !== "win32";
export function launch(command: string[], root: string, env: Record<string, string>): ChildProcess {
  const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(MTOOL_|GROQ_API_KEY$|npm_|INIT_CWD$|NODE_TEST_CONTEXT$)/i.test(name)));
  const [file, args] = program(command);
  const child = spawn(file, args, { cwd: root, env: { ...own, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: ownGroup });
  running.add(child);
  child.once("close", () => running.delete(child));
  return child;
}
export function kill(child: ChildProcess, signal: NodeJS.Signals = "SIGTERM") {
  if (!child.pid) return;
  if (ownGroup) try { process.kill(-child.pid, signal); } catch { /* the group has already ended */ }
  else spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
}
process.once("exit", () => { for (const child of running) kill(child, "SIGKILL"); });

/** The project's own .env values are passed on in memory. They are never stored or shown. */
export async function projectEnv(folder: string): Promise<Record<string, string>> {
  // Mtool's own file holds the key of the AI. No tested app may see it.
  if (resolve(folder) === resolve(HOME)) return {};
  try { return parseEnv(await readFile(join(folder, ".env"), "utf8")) as Record<string, string>; } catch { return {}; }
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

/** A disposable PostgreSQL with one empty database. stop() removes everything. */
export async function startPostgres(): Promise<{ url: string; port: number; stop: () => Promise<void> }> {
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
  let databaseStarted = false;
  const stop = async () => {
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
    try { await admin.query("CREATE DATABASE app"); } finally { await admin.end(); }
    return { url: `postgresql://mtool:mtool@127.0.0.1:${dbPort}/app`, port: dbPort, stop };
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  }
}

/** Starts a disposable PostgreSQL and the app. stop() removes both. envFolder is the project that owns the .env file, never another one. */
export async function startEnvironment(manifest: Manifest, buildId: string, root: string, envFolder = PROJECT): Promise<Environment> {
  const build = manifest.builds.find((b) => b.id === buildId);
  if (!build) throw new Error(`Unknown build "${buildId}"`);

  const { url: databaseUrl, port: dbPort, stop: stopDatabase } = await startPostgres();
  let app: ChildProcess | undefined, page: Awaited<ReturnType<typeof startPage>> | undefined;
  const stop = async () => {
    await page?.stop();
    if (app) {
      const closed = new Promise((resolve) => app!.once("close", resolve));
      const over = exited(app) && !running.has(app);
      kill(app);
      if (!over && (await Promise.race([closed.then(() => true), sleep(5000, false)])) === false) kill(app, "SIGKILL");
    }
    await stopDatabase();
  };

  try {
    const values: Record<string, string> = { database_url: databaseUrl, db_host: "127.0.0.1", db_port: String(dbPort), db_user: "mtool", db_password: "mtool", db_name: "app" };
    const base = join(root, manifest.app.folder ?? "."), fromProject = await projectEnv(join(envFolder, manifest.app.folder ?? "."));
    const variables = (extra: Record<string, string>) => ({
      ...fromProject, DATABASE_URL: databaseUrl, PGHOST: "127.0.0.1", PGPORT: String(dbPort), PGUSER: "mtool", PGPASSWORD: "mtool", PGDATABASE: "app",
      ...Object.fromEntries(Object.entries(manifest.app.env ?? {}).map(([k, v]) => [k, v.replace(/\{(\w+)\}/g, (all, name: string) => ({ ...values, port: extra.PORT ?? "0" })[name] ?? all)])),
      ...extra,
    });
    const run = async (command: string[], what: string) => {
      const child = launch(withPython(command, base), base, variables({}));
      let output = "";
      child.stdout!.on("data", (d) => (output += d));
      child.stderr!.on("data", (d) => (output += d));
      const code = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));
      if (code !== 0) throw new Error(`${what} "${command.join(" ")}" failed with code ${code}: ${output.trim().slice(-500)}`);
    };
    for (const file of manifest.setup_sql ?? []) {
      await runSql(databaseUrl, await readFile(join(root, file), "utf8")).catch((e: Error) => { throw new Error(`${file} could not be run: ${e.message}`); });
    }
    for (const command of manifest.setup ?? []) await run(command, "Setup command");
    let restore: (() => Promise<void>) | undefined;
    const reset = () => (manifest.reset ? run(manifest.reset, "Reset command") : restore!());
    if (manifest.reset) await reset();

    const port = await freePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const logs: string[] = [];
    app = launch(withPython(manifest.app.start, base).map((x) => x.replaceAll("{port}", String(port))), base, variables({ ...build.env, PORT: String(port), PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1" }));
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

    const patience = manifest.timeouts.start_ms ?? 15_000;
    const deadline = Date.now() + patience;
    while (true) {
      if (startError || exited(app)) throw new Error(`App did not start: ${startError?.message ?? logs.find((l) => /^\w*error:/i.test(l)) ?? logs.at(-1) ?? "it exited without output"}`);
      // An API behind a separate page may have nothing at its first address, so any answer counts there.
      const ready = await fetch(baseUrl + (manifest.page ? "/" : manifest.app.ready_path)).then((r) => r.ok || !!manifest.page, () => false);
      if (ready) break;
      if (Date.now() > deadline) throw new Error(`App did not answer at ${manifest.app.ready_path} within ${patience / 1000} seconds`);
      await sleep(100);
    }
    if (manifest.page) page = await startPage(manifest.page, root, baseUrl, await projectEnv(join(envFolder, manifest.page.folder)), patience);
    if (!manifest.reset) restore = await takeSnapshot(databaseUrl);
    return { baseUrl: page?.url ?? baseUrl, databaseUrl, logs, reset, stop };
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  }
}
