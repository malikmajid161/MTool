import { unityRoot, generatedUnity } from "./unity-scope.ts";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, relative } from "node:path";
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
  const unity = unityRoot(root);
  const copy = await realpath(await mkdtemp(join(tmpdir(), "mtool-agent-")));
  const remove = () => rm(copy, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }).catch((e: Error) => console.error(`Cleanup failed: ${e.message}`));
  const walk = async (folder: string): Promise<void> => {
    await mkdir(join(copy, relative(root, folder)), { recursive: true });
    for (const d of await readdir(folder, { withFileTypes: true })) {
      if (unity && folder === root && generatedUnity.has(d.name)) continue;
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
/** Looks for a script in the folder that installs the project's Python packages (a run/install .bat or .sh with pip). */
function findInstaller(folder: string): string | null {
  let names: string[] = []; try { names = readdirSync(folder); } catch { return null; }
  for (const n of names) if (/\.(bat|cmd|sh|ps1)$/i.test(n) && /^(run|start|setup|install|bootstrap)/i.test(n)) {
    try { if (/pip\s+install|python\s+-m\s+venv|poetry\s+install|pipenv\s+install/i.test(readFileSync(join(folder, n), "utf8"))) return n; } catch { /* unreadable */ }
  }
  return null;
}

export async function pythonFor(service: Service, extra: string[] = [], allowInstall = true): Promise<{ python: string } | { blocked: string }> {
  if (service.kind === "Django") return { blocked: "Mtool cannot start Django projects yet" };
  const own = projectPython(service.folder);
  if (own && (await execute([own, "-c", "import sys, importlib.util as u; sys.exit(any(u.find_spec(m) is None for m in sys.argv[1:]))", ...service.modules], service.folder, 60)).code === 0) return { python: own };
  if (!service.requirements) { const inst = findInstaller(service.folder); return { blocked: `It has no requirements.txt. Its imports are: ${service.imports.join(", ")}.${inst ? ` Its own installer ${inst} installs these — run it once, then Mtool can use that environment.` : " Add a requirements.txt (or a .venv) so Mtool can install them in a copy."}` }; }
  if (HUGE.test(service.requirements)) return { blocked: `Its Python packages are not installed, and ${HUGE.exec(service.requirements)![1]} is too large to download without asking. Make a .venv folder with them in ${basename(service.folder)}` };
  const base = findProgram(["python3", "python"]);
  if (!base) return { blocked: "Python is not installed on this computer" };
  const list = join(service.folder, "requirements.txt");
  if (!existsSync(list)) return { blocked: "Its packages are not installed, and it has no requirements.txt" };
  const folder = join(HOME, "mtool-output", "python", createHash("sha256").update(service.requirements + extra.join()).digest("hex").slice(0, 16)), windows = process.platform === "win32", python = join(folder, windows ? "Scripts" : "bin", windows ? "python.exe" : "python"), ready = join(folder, "mtool-ready");
  if (!allowInstall && !existsSync(ready)) return { blocked: "Python environment missing" };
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

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2" };
/** Shows plain HTML files. Works on the copy only. */
export async function serveFolder(folder: string): Promise<{ url: string; stop: () => Promise<void> }> {
  const server = http.createServer(async (req, res) => {
    const path = join(folder, decodeURIComponent(new URL(req.url!, "http://x").pathname)), file = (await stat(path).catch(() => null))?.isDirectory() ? join(path, "index.html") : path, data = file.startsWith(folder) ? await readFile(file).catch(() => null) : null;
    res.writeHead(data ? 200 : 404, { "Content-Type": data ? TYPES[extname(file).toLowerCase()] ?? "application/octet-stream" : "text/plain" }); res.end(data ?? "Not found");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, stop: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); } };
}

/** Starts a Node server (express, fastify, koa) on a free port and waits until it answers. */
export async function startNodeService(folder: string, start: string[]): Promise<{ url: string; stop: () => Promise<void> }> {
  const port = await freePort(), url = `http://127.0.0.1:${port}`;
  const child = launch(start, folder, { PORT: String(port), NODE_ENV: "development", BROWSER: "none" });
  let output = "", failed: Error | undefined;
  child.once("error", (e) => { failed = e; });
  for (const st of [child.stdout!, child.stderr!]) st.on("data", (d) => { output = (output + d).slice(-4000); });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const closed = new Promise<boolean>((done) => child.once("close", () => done(true)));
    kill(child);
    if (!(await Promise.race([closed, new Promise<boolean>((done) => setTimeout(() => done(false), 4000))]))) kill(child, "SIGKILL");
  };
  for (const end = Date.now() + 40_000; ;) {
    if (failed || child.exitCode !== null) throw new Error(`It does not start: ${failed?.message ?? output.trim().split("\n").filter(Boolean).slice(-1)[0]?.slice(0, 300) ?? "no message"}`);
    if (await fetch(url, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false)) return { url, stop };
    if (Date.now() > end) { await stop(); throw new Error("It did not answer within 40 seconds"); }
    await new Promise((r) => setTimeout(r, 200));
  }
}
