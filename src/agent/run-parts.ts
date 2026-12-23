import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, readdir, realpath, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { freePort, kill, launch } from "../environment.ts";
import { isPrivate } from "../init/detect.ts";
import { execute } from "../health/tools.ts";
import { HOME } from "../project.ts";
import { findProgram, projectPython } from "../toolbox/install.ts";
import type { Service } from "./understand.ts";

const LEFT_OUT = /^(\.git|\.env.*|dist.*|.*[-_]dist|build|out|release|coverage|__pycache__|mtool-output|\.qa.*|\.cache|\.next|\.turbo)$/, SECRET = /\.(pem|key|p12|pfx)$/i, LINKED = new Set(["node_modules", ".venv", "venv"]);
const BIGGEST = 20_000_000;
/** Everything that runs, runs here. Secrets and local databases stay behind, so a test cannot reach real data. */
export async function workingCopy(root: string): Promise<{ root: string; remove: () => Promise<void> }> {
  const copy = await realpath(await mkdtemp(join(tmpdir(), "mtool-agent-")));
  const remove = () => rm(copy, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }).catch((e: Error) => console.error(`Cleanup failed: ${e.message}`));
  const walk = async (folder: string): Promise<void> => {
    await mkdir(join(copy, relative(root, folder)), { recursive: true });
    for (const d of await readdir(folder, { withFileTypes: true })) {
      const from = join(folder, d.name), to = join(copy, relative(root, from));
      if (LINKED.has(d.name) && (await stat(from).catch(() => null))?.isDirectory()) { await symlink(await realpath(from), to, "junction"); continue; }
      if ((LEFT_OUT.test(d.name) && d.name !== ".env.example") || SECRET.test(d.name) || d.isSymbolicLink()) continue;
      if (d.isDirectory()) await walk(from);
      else if (d.isFile() && !/\.(db|sqlite3?)(-\w+)?$/i.test(d.name) && (await lstat(from)).size <= BIGGEST) await cp(from, to);
    }
  };
  try { await walk(root); return { root: copy, remove }; } catch (e) { await remove(); throw e; }
}

/** A few packages are larger than a gigabyte. The agent never downloads them by itself. */
const HUGE = /^\s*(torch|tensorflow|jax|paddlepaddle|vllm|bitsandbytes|xformers)\b/im;
export async function pythonFor(service: Service, extra: string[] = []): Promise<{ python: string } | { blocked: string }> {
  const own = projectPython(service.folder);
  if (own && (await execute([own, "-c", `import ${service.kind.toLowerCase()}`], service.folder, 60)).code === 0) return { python: own };
  if (HUGE.test(service.requirements)) return { blocked: `Its Python packages are not installed, and ${HUGE.exec(service.requirements)![1]} is too large to download without asking. Make a .venv folder with them in ${basename(service.folder)}` };
  const base = findProgram(["python3", "python"]);
  if (!base) return { blocked: "Python is not installed on this computer" };
  const list = join(service.folder, "requirements.txt");
  if (!existsSync(list)) return { blocked: "Its packages are not installed, and it has no requirements.txt" };
  const folder = join(HOME, "mtool-output", "python", createHash("sha256").update(service.requirements + extra.join()).digest("hex").slice(0, 16)), windows = process.platform === "win32", python = join(folder, windows ? "Scripts" : "bin", windows ? "python.exe" : "python"), ready = join(folder, "mtool-ready");
  if (!existsSync(ready)) {
    await rm(folder, { recursive: true, force: true });
    const made = await execute([base, "-m", "venv", folder], service.folder, 180);
    const r = made.code === 0 ? await execute([python, "-m", "pip", "install", "-q", "--disable-pip-version-check", "-r", list, ...extra], service.folder, 600) : made;
    if (r.code !== 0) return { blocked: `Its Python packages could not be installed: ${r.output.trim().split("\n").filter((l) => /error/i.test(l)).slice(-1)[0]?.slice(0, 250) ?? "pip failed"}` };
    await mkdir(ready);
  }
  return { python };
}

export async function startService(service: Service, folder: string, python: string): Promise<{ url: string; stop: () => Promise<void> }> {
  const port = await freePort(), url = `http://127.0.0.1:${port}`, factory = service.app.endsWith("()"), app = service.app.replace("()", "");
  const command = service.kind === "FastAPI" ? [python, "-m", "uvicorn", app, ...(factory ? ["--factory"] : []), "--host", "127.0.0.1", "--port", String(port)] : [python, "-m", "flask", "--app", service.app, "run", "--port", String(port)];
  const env = Object.fromEntries(service.variables.filter((v) => isPrivate(v, "x")).map((v) => [v, "mtool-disabled"]));
  const child = launch(command, folder, { ...env, PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1" });
  let output = "", failed: Error | undefined;
  child.once("error", (e) => { failed = e; });
  for (const s of [child.stdout!, child.stderr!]) s.on("data", (d) => { output = (output + d).slice(-4000); });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const closed = new Promise<boolean>((done) => child.once("close", () => done(true)));
    kill(child);
    if (!(await Promise.race([closed, new Promise<boolean>((done) => setTimeout(() => done(false), 4000))]))) kill(child, "SIGKILL");
  };
  for (const end = Date.now() + 60_000; ;) {
    if (failed || child.exitCode !== null) throw new Error(`It does not start: ${failed?.message ?? output.trim().split("\n").filter(Boolean).slice(-1)[0]?.slice(0, 300) ?? "no message"}`);
    if (await fetch(url, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false)) return { url, stop };
    if (Date.now() > end) { await stop(); throw new Error("It did not answer within 60 seconds"); }
    await new Promise((r) => setTimeout(r, 200));
  }
}
