import type { ToolInfo } from "../../contracts/toolbox.ts";
import { parts } from "../health/tools.ts";
import { stateOf } from "./install.ts";
import { aiTools } from "./tools/ai.ts";
import { apiTools } from "./tools/api.ts";
import { browserTools } from "./tools/browser.ts";
import { databaseTools } from "./tools/database.ts";
import { logTools } from "./tools/logs.ts";
import type { Tool } from "./types.ts";

export const TOOLS: Tool[] = [...browserTools, ...apiTools, ...databaseTools, ...logTools, ...aiTools].sort((a, b) => a.number - b.number);
export const findTool = (id: unknown) => TOOLS.find((t) => t.id === id);

export async function describeTools(project: string): Promise<ToolInfo[]> {
  const all = await parts(project).catch(() => []);
  return Promise.all(TOOLS.map(async (t) => {
    const { id, number, name, group, kind, what, docs, fields, needs } = t, { state, message } = await stateOf(t, all);
    return { id, number, name, group, kind, what, docs, serves: t.serves ?? false, state, message, fields, install: needs && "packages" in needs ? { packages: Object.entries(needs.packages).map(([n, v]) => `${n} ${v}`), from: needs.type === "npm" ? "npm" as const : "PyPI" as const } : null };
  }));
}
