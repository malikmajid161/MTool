import { join } from "node:path";
import type { ToolRun } from "../../contracts/toolbox.ts";
import { OUTPUT, PROJECT } from "../project.ts";
import { loadCheck } from "./checks.ts";
import { describeTools, findTool } from "./registry.ts";
import { newRun, readInputs, Toolbox } from "./run.ts";
import { Sessions } from "./sessions.ts";

export function toolReport(r: ToolRun): string {
  const lines = [`${(r.status === "error" ? "error" : r.outcome ?? "info").toUpperCase()}: ${r.tool_name}. ${r.error ?? r.summary}`];
  for (const m of r.metrics) lines.push(`  ${m.name}: ${m.value} ${m.unit}${m.limit === null ? "" : ` (limit ${m.limit})`}`);
  for (const p of r.problems) lines.push(`\n  ${p.title}`, ...(p.place ? [`    ${p.place.file}:${p.place.line}  ${p.place.lines[p.place.line - p.place.first_line]?.trim() ?? ""}`] : []), `    Why: ${p.why}`, `    Fix: ${p.fix}`, ...p.evidence.slice(0, 2).map((e) => `    Seen: ${e.split("\n")[0]}`));
  for (const t of r.tables) lines.push(`\n  ${t.title}`, `    ${t.columns.join(" | ")}`, ...t.rows.slice(0, 20).map((row) => `    ${row.map((c) => (c === null ? "" : String(c))).join(" | ")}`), ...(t.rows.length + t.more > 20 ? [`    and ${t.rows.length + t.more - 20} more`] : []));
  if (r.text) lines.push("", r.text.slice(0, 2000));
  for (const s of r.steps) lines.push("", toolReport(s));
  return lines.join("\n");
}
const print = (e: { type: string; step: string }) => { if (e.type === "progress") console.error(`  ${e.step}`); };

export async function listTools(): Promise<number> {
  for (const t of await describeTools(PROJECT)) console.log(`${String(t.number).padStart(2)}  ${t.id.padEnd(24)} ${t.state === "ready" ? "ready    " : t.state === "needs_install" ? "install  " : "missing  "} ${t.name}${t.state === "missing" ? `\n      ${t.message}` : ""}`);
  console.log("\nRun one:   npm run tool -- <name> field=value\nInstall:   npm run tool -- <name> --install\nFields:    npm run tool -- <name> --help\nA check:   npm run tool -- check <name of the saved check>");
  return 0;
}

export async function runTool(id: string, args: string[]): Promise<number> {
  const sessions = new Sessions(), folder = join(OUTPUT, "tool-runs"), box = new Toolbox(PROJECT, folder, sessions);
  if (id === "check") {
    const check = await loadCheck(PROJECT, args[0] ?? "");
    if (!check) throw new Error(`No project check named ${args[0] ?? ""}`);
    const run = newRun({ id: "project-check", name: "Project check" }, check.name);
    await box.runCheck(check, run, print);
    console.log(toolReport(run));
    return run.outcome === "passed" ? 0 : 1;
  }
  const tool = findTool(id);
  if (!tool) throw new Error(`There is no tool "${id}". See: npm run tools`);
  if (args.includes("--help")) { console.log(`${tool.name}\n${tool.what}\n${tool.docs}\n\n${tool.fields.map((f) => `  ${f.name}${f.required ? " (needed)" : ""}  ${f.label}${f.options.length ? `: ${f.options.join(", ")}` : ""}${f.default ? `  [${f.default}]` : ""}${f.help ? `\n      ${f.help}` : ""}`).join("\n")}`); return 0; }
  if (args.includes("--install")) { const run = newRun(tool, `Install ${tool.name}`); await box.install(tool, run, print); console.log(run.error ?? run.summary); if (run.status === "error") return 2; if (args.length === 1) return 0; }
  const inputs = readInputs(tool, Object.fromEntries(args.filter((a) => a !== "--install").map((a) => { const i = a.indexOf("="); if (i < 1) throw new Error(`Write field=value instead of "${a}"`); return [a.slice(0, i), a.slice(i + 1).replaceAll("\\n", "\n")]; })));
  const run = await box.run(tool, newRun(tool, tool.name), inputs, print);
  console.log(`${toolReport(run)}\n\nSaved in ${join(folder, run.run_id)}`);
  if (run.session) { console.log("\nPress Ctrl+C to stop it."); await new Promise(() => { setInterval(() => {}, 60_000); }); }
  return run.status === "error" ? 2 : run.outcome === "failed" ? 1 : 0;
}
