import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import type { ToolState } from "../../contracts/toolbox.ts";
import { execute, type Part } from "../health/tools.ts";
import { HOME } from "../project.ts";
import { ToolError, type Need, type Tool } from "./types.ts";

/** Tools live beside Mtool's results, never in the tested project. Each has its own folder, so versions cannot collide. */
const TOOLS = process.env.MTOOL_TOOLS || join(HOME, "mtool-output", "tools");
const windows = process.platform === "win32";
const folderOf = (tool: Pick<Tool, "id">) => join(TOOLS, tool.id);
const venvPython = (folder: string) => join(folder, "venv", windows ? "Scripts" : "bin", windows ? "python.exe" : "python");

export function findProgram(names: string[]): string | null {
  const endings = windows ? [".exe", ".cmd", ".bat"] : [""];
  for (const folder of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) for (const name of names) for (const end of endings) {
    const path = join(folder, name + end);
    if (existsSync(path)) return path;
  }
  return null;
}

const stamp = (need: Need) => ("packages" in need ? JSON.stringify(need.packages) : "");
async function installed(tool: Tool): Promise<boolean> {
  return (await readFile(join(folderOf(tool), "installed.json"), "utf8").catch(() => null)) === stamp(tool.needs!);
}

export async function stateOf(tool: Tool, parts: Part[]): Promise<{ state: ToolState; message: string }> {
  const need = tool.needs;
  if (!need) return { state: "ready", message: "" };
  if (need.type === "program") return findProgram(need.names) ? { state: "ready", message: "" } : { state: "missing", message: need.hint };
  if (need.type === "project") return need.find(parts) ? { state: "ready", message: "" } : { state: "missing", message: need.hint };
  if (await installed(tool)) return { state: "ready", message: "" };
  if (need.type === "python" && !findProgram(["python3", "python"])) return { state: "missing", message: "Install Python 3.10 or newer from python.org, then restart Mtool" };
  return { state: "needs_install", message: `Mtool can install ${Object.keys(need.packages).join(", ")}. It stays in Mtool's own folder` };
}

/** Downloads the exact versions that were tested with Mtool. */
export async function install(tool: Tool, say: (t: string) => void): Promise<void> {
  const need = tool.needs;
  if (!need || !("packages" in need)) throw new ToolError(`${tool.name} is not installed by Mtool`);
  if (await installed(tool)) return;
  const folder = folderOf(tool);
  await mkdir(folder, { recursive: true });
  const fail = (what: string, r: { output: string; late: boolean }) => { throw new ToolError(`${tool.name} could not be installed. ${r.late ? "It took too long" : r.output.trim().split("\n").filter((l) => !/^npm (warn|notice)/i.test(l)).slice(-3).join(" ").slice(0, 400) || what}`); };
  say(`Installing ${tool.name}. This happens once`);
  if (need.type === "npm") {
    await writeFile(join(folder, "package.json"), JSON.stringify({ private: true, dependencies: need.packages }));
    const r = await execute(["npm", "install", "--no-audit", "--no-fund", "--omit=dev", "--loglevel=error"], folder, 900);
    if (r.code !== 0) fail("npm failed", r);
  } else {
    if (!existsSync(venvPython(folder))) {
      const r = await execute([findProgram(["python3", "python"])!, "-m", "venv", join(folder, "venv")], folder, 180);
      if (r.code !== 0) fail("Python could not create an environment", r);
    }
    const r = await execute([venvPython(folder), "-m", "pip", "install", "--disable-pip-version-check", "-q", ...Object.entries(need.packages).map(([n, v]) => `${n}==${v}`)], folder, 1200);
    if (r.code !== 0) fail("pip failed", r);
  }
  await writeFile(join(folder, "installed.json"), stamp(need));
}

/** Entry file of a command in an installed package. Running it through Node needs no shell. */
export function npmEntry(tool: Tool, parts: Part[] | null) {
  return (name: string, file?: string): string => {
    const roots = parts ? parts.map((p) => p.folder) : [folderOf(tool)];
    for (const root of roots) {
      const base = join(root, "node_modules", name);
      if (!existsSync(base)) continue;
      return file ? join(base, file) : base;
    }
    throw new ToolError(`${name} is not installed`);
  };
}
export const toolPython = (tool: Tool) => venvPython(folderOf(tool));
export function projectPython(project: string): string | null {
  for (const name of [".venv", "venv", "env"]) { const q = join(project, name, windows ? "Scripts" : "bin", windows ? "python.exe" : "python"); if (existsSync(q)) return q; }
  // Tests set MTOOL_IGNORE_SYSTEM_PYTHON so a project with no venv of its own behaves the same on every host,
  // instead of silently using whatever packages the machine's global Python happens to have.
  if (process.env.MTOOL_IGNORE_SYSTEM_PYTHON) return null;
  return findProgram(["python3", "python"]);
}
