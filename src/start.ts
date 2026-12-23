import { fork, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Imports nothing that needs installed packages, because this file installs them.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LAST_ATTEMPT = 10;

interface Lock { packages?: Record<string, { version?: string; optional?: boolean; link?: boolean }> }

/** Packages that the lock file asks for and that are not installed in that version. */
export function outdated(wanted: Lock, installed: Lock | null): string[] {
  if (!installed) return ["everything"];
  return Object.entries(wanted.packages ?? {})
    .filter(([path, p]) => path && !p.link && !(p.optional && !installed.packages?.[path]) && installed.packages?.[path]?.version !== p.version)
    .map(([path]) => path.replace(/^.*node_modules\//, ""));
}

const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8")) as Lock;

export async function newestChange(paths: string[]): Promise<number> {
  let newest = 0;
  for (const path of paths) {
    const info = await stat(path).catch(() => null);
    if (!info) continue;
    newest = Math.max(newest, info.isDirectory() ? await newestChange((await readdir(path)).map((name) => join(path, name))) : info.mtimeMs);
  }
  return newest;
}

function npm(args: string, folder: string): Promise<void> {
  return new Promise((done, fail) => {
    // npm is a script on Windows and needs a shell. The arguments are fixed texts.
    const child = spawn(`npm ${args}`, { cwd: folder, shell: true, stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
    child.once("error", fail).once("exit", (code) => (code === 0 ? done() : fail(new Error(`"npm ${args}" failed in ${folder}. The lines above say why`))));
  });
}

async function install(folder: string, name: string) {
  const missing = outdated(await readJson(join(folder, "package-lock.json")), await readJson(join(folder, "node_modules", ".package-lock.json")).catch(() => null));
  if (!missing.length) return;
  console.log(`Installing packages for ${name}. This can take a few minutes the first time`);
  await npm("ci --no-audit --no-fund", folder);
}

async function buildUi() {
  const ui = join(ROOT, "ui");
  if (!existsSync(join(ui, "package.json"))) return;
  const built = await newestChange([join(ui, "dist", "index.html")]);
  const changed = await newestChange(["src", "public", "index.html", "package-lock.json", "vite.config.ts"].map((p) => join(ui, p)).concat(join(ROOT, "contracts")));
  if (built && built >= changed) return;
  await install(ui, "the interface");
  console.log("Building the interface");
  await npm("run build", ui);
}

/** Edge or Chrome can show one address without tabs and an address bar, like an application. */
function appWindow(): string | undefined {
  if (process.platform !== "win32") return undefined;
  return [process.env["PROGRAMFILES(X86)"], process.env.PROGRAMFILES, process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [join(d!, "Microsoft/Edge/Application/msedge.exe"), join(d!, "Google/Chrome/Application/chrome.exe")]).find(existsSync);
}
function open(url: string) {
  const browser = process.env.MTOOL_WINDOW ? appWindow() : undefined;
  const [program, args] = browser ? [browser, [`--app=${url}`]] as const : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] as const : process.platform === "darwin" ? ["open", [url]] as const : ["xdg-open", [url]] as const;
  // Without a desktop the address in the terminal is enough.
  spawn(program, args, { stdio: "ignore", detached: true, windowsHide: true }).once("error", () => {}).unref();
}

/** true when the program on this port is Mtool and tests the same project. */
export async function isMtool(url: string, projectId: string): Promise<boolean> {
  try {
    const answer = await fetch(`${url}/api/project`, { signal: AbortSignal.timeout(2000) });
    const project = (await answer.json()) as { builds?: unknown; project_id?: unknown };
    return answer.ok && Array.isArray(project.builds) && project.project_id === projectId;
  } catch { return false; }
}

export async function start(first: number, startServer: (port: number) => Promise<{ url: string }>, projectId: string): Promise<{ url: string; already: boolean }> {
  for (let port = first; ; port++) {
    try { return { url: (await startServer(port)).url, already: false }; } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || port - first >= LAST_ATTEMPT) throw error;
      const url = `http://127.0.0.1:${port}`;
      if (await isMtool(url, projectId)) return { url, already: true };
    }
  }
}

/** Runs Mtool for one project. "open" asks the program above for another project. */
async function work() {
  const { startServer } = await import("./server.ts");
  const { PROJECT, PROJECT_ID } = await import("./project.ts");
  let running: { close: () => Promise<void> } | undefined;
  const open = (folder: string) => void (async () => { await running?.close(); process.send!({ open: folder }, () => process.exit(0)); })();
  const { url, already } = await start(Number(process.env.MTOOL_PORT ?? 4317), async (port) => { const s = await startServer(port, process.send ? { open } : {}); running = s; return s; }, PROJECT_ID);
  console.log(already ? `Mtool is already running at ${url}` : `Mtool is running at ${url}\nProject: ${PROJECT}\nPress Ctrl+C to stop`);
  await new Promise<void>((done) => process.send!({ ready: url, project: PROJECT }, () => done()));
  if (already) process.exit(0);
}

export interface Message { open?: string; ready?: string; project?: string }
/** Keeps one Mtool running. A new project gets a new process, so that nothing of the old one stays in memory. */
export async function supervise(run: (folder: string | null, port: string | null) => Promise<{ code: number; messages: Message[] }>): Promise<number> {
  let folder: string | null = null, port: string | null = null, last: string | null = null;
  for (;;) {
    const { code, messages } = await run(folder, port), ready = messages.find((m) => m.ready), next = messages.find((m) => m.open)?.open;
    if (ready) { port = new URL(ready.ready!).port; last = ready.project!; }
    if (next) { folder = next; continue; }
    // The new project could not start. The last one that worked comes back.
    if (!ready && code !== 0 && last && folder !== last) { console.error("Mtool could not open this project and returns to the last one"); folder = last; continue; }
    return code;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.env.MTOOL_WORKER && process.send) await work();
    else {
      await install(ROOT, "Mtool");
      await buildUi();
      // Ctrl+C reaches both programs. This one waits until the other has cleaned up.
      process.on("SIGINT", () => {});
      let opened = !!process.env.MTOOL_NO_OPEN;
      process.exitCode = await supervise((folder, port) => new Promise((done) => {
        const child = fork(fileURLToPath(import.meta.url), folder ? [] : process.argv.slice(2), { execArgv: process.execArgv, env: { ...process.env, MTOOL_WORKER: "1", ...(folder && { MTOOL_PROJECT: folder }), ...(port && { MTOOL_PORT: port }) } }), messages: Message[] = [];
        const end = () => { child.kill(); };
        process.once("SIGTERM", end).once("exit", end);
        child.on("message", (m: Message) => { messages.push(m); if (m.ready && !opened) { opened = true; open(m.ready); } });
        child.once("exit", (code) => { process.off("SIGTERM", end).off("exit", end); done({ code: code ?? 0, messages }); });
      }));
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
