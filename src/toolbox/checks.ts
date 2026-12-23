import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CheckStep, ProjectCheck } from "../../contracts/toolbox.ts";
import { RequestError } from "../errors.ts";
import { findTool } from "./registry.ts";
import { readInputs } from "./run.ts";

const FOLDER = "mtool-checks", ID = /^[a-z0-9][a-z0-9-]{0,60}$/, MOST = 40;
const bad = (message: string) => new RequestError(400, "invalid_check", message);

export function parseCheck(input: { name?: unknown; steps?: unknown }, id?: string): ProjectCheck {
  const { name, steps } = input;
  if (typeof name !== "string" || !name.trim() || name.length > 100) throw bad("Give the check a name of up to 100 letters");
  if (!Array.isArray(steps) || !steps.length || steps.length > MOST) throw bad(`Add between 1 and ${MOST} steps`);
  const own = id ?? name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  if (!ID.test(own)) throw bad("The name needs at least one letter or number from A to Z");
  return { schema_version: 1, id: own, name: name.trim(), steps: steps.map((s: Partial<CheckStep>, i) => {
    const tool = findTool(s?.tool_id), where = `Step ${i + 1}`;
    if (!tool) throw bad(`${where} uses an unknown tool`);
    let inputs;
    try { inputs = readInputs(tool, s.inputs); } catch (e) { throw bad(`${where}: ${(e as Error).message}`); }
    // The file goes to Git, so a key may only be named in it.
    for (const f of tool.fields) if (f.type === "secret" && inputs[f.name] && !/^\{\{\s*env\.[\w.-]+\s*\}\}$/.test(inputs[f.name]!)) throw bad(`${where}: do not save ${f.label}. Put it into the .env file of your project and write {{env.NAME}} here`);
    const open = [...(inputs.headers ?? "").split("\n").filter((l) => /^[^:]*(auth|key|token|cookie|secret)[^:]*:/i.test(l)), ...(inputs.steps ?? "").split("\n").filter((l) => /\*=/.test(l))];
    if (open.some((l) => !/\{\{\s*env\./.test(l))) throw bad(`${where}: do not save a secret. Put it into the .env file of your project and write {{env.NAME}} here`);
    const keep = s.keep ?? {};
    if (typeof keep !== "object" || Array.isArray(keep) || Object.entries(keep).some(([k, v]) => !/^[\w-]{1,40}$/.test(k) || typeof v !== "string")) throw bad(`${where}: a kept value needs a short name and a path`);
    return { tool_id: tool.id, title: String(s.title ?? "").slice(0, 100) || tool.name, inputs: Object.fromEntries(Object.entries(inputs).filter(([, v]) => v !== "")), keep };
  }) };
}

export async function loadCheck(project: string, id: string): Promise<ProjectCheck | null> {
  if (!ID.test(id)) return null;
  const text = await readFile(join(project, FOLDER, `${id}.json`), "utf8").catch(() => null);
  if (!text) return null;
  let value;
  try { value = JSON.parse(text); } catch { throw bad(`${FOLDER}/${id}.json is not valid JSON`); }
  return parseCheck(value, id);
}
export async function listChecks(project: string): Promise<{ checks: ProjectCheck[]; unreadable: { file: string; message: string }[] }> {
  const names = (await readdir(join(project, FOLDER)).catch(() => [])).filter((n) => n.endsWith(".json")).sort(), checks = [], unreadable = [];
  for (const n of names) try { const c = await loadCheck(project, n.slice(0, -5)); if (c) checks.push(c); } catch (e) { unreadable.push({ file: `${FOLDER}/${n}`, message: (e as Error).message }); }
  return { checks, unreadable };
}
export async function saveCheck(project: string, check: ProjectCheck, replace: boolean): Promise<ProjectCheck> {
  await mkdir(join(project, FOLDER), { recursive: true });
  await writeFile(join(project, FOLDER, `${check.id}.json`), `${JSON.stringify(check, null, 2)}\n`, { flag: replace ? "w" : "wx" }).catch((e: NodeJS.ErrnoException) => { throw e.code === "EEXIST" ? new RequestError(409, "check_exists", `A check named "${check.name}" already exists`) : e; });
  return check;
}
