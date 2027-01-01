import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FixedProblem } from "../../contracts/examination.ts";
import type { AreaResult, HealthSeverity } from "../../contracts/health.ts";
import type { SourceFile } from "../health/source.ts";
import type { Found } from "../health/tools.ts";
import { HOME, projectId } from "../project.ts";

const VERSION = 1;
export interface Kept { title: string; file: string | null; severity: HealthSeverity; step: string; first_seen: string; fixed_at: string | null }
export interface CachedStep { key: string; problems: Found[]; area: AreaResult | null; message: string; tools: string[]; duration_ms: number }
export interface Memory { version: number; problems: Record<string, Kept>; steps: Record<string, CachedStep> }

const sha = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 20);
export const memoryPath = (root: string) => join(HOME, "mtool-output", "memory", `${projectId(root)}.json`);
export async function recall(path: string): Promise<Memory> {
  try { const m = JSON.parse(await readFile(path, "utf8")) as Memory; if (m.version === VERSION) return m; } catch { /* the first look, or a damaged file */ }
  return { version: VERSION, problems: {}, steps: {} };
}
export async function remember(path: string, memory: Memory) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.new`, JSON.stringify(memory));
  await rename(`${path}.new`, path);
}

/** The same problem keeps its name when lines above it are added. Numbers in a title, such as a count, do not matter. */
export function nameOf(p: Found): string {
  const line = p.place?.lines[p.place.line - p.place.first_line]?.replace(/\s+/g, " ").trim() ?? "";
  return sha(`${p.area}|${p.title.replace(/\d+/g, "#")}|${p.place?.file ?? ""}|${line}`);
}
/** Changes when a file changes that the step looks at, or when the step itself changes. */
/** The checks themselves. After an update of Mtool an old "good" must not be reused for rules that never saw the project. */
export const RULES = sha(["../health", "."].flatMap((folder) => { const url = new URL(`${folder}/`, import.meta.url); return readdirSync(url).filter((n) => n.endsWith(".ts")).sort().map((n) => readFileSync(new URL(n, url), "utf8")); }).join("\0"));
export const keyOf = (id: string, files: SourceFile[], extra: string, rules = RULES) => sha(`${VERSION}|${rules}|${id}|${extra}|${files.map((f) => `${f.file}:${sha(f.text)}`).join("|")}`);

/** Compares this look with all earlier ones. Only a step that worked this time can call its own problems fixed. */
export function compare(memory: Memory, found: { step: string; problem: Found }[], finished: Set<string>, now: string, readOnPartialRun?: ReadonlySet<string>): { states: Map<string, "new" | "known" | "returned">; fixed: FixedProblem[] } {
  const states = new Map<string, "new" | "known" | "returned">(), fixed: FixedProblem[] = [];
  for (const { step, problem } of found) {
    const name = nameOf(problem), old = memory.problems[name];
    if (states.has(name)) continue;
    states.set(name, !old ? "new" : old.fixed_at ? "returned" : "known");
    memory.problems[name] = { title: problem.title, file: problem.place?.file ?? null, severity: problem.severity, step, first_seen: old?.first_seen ?? now, fixed_at: null };
  }
  for (const [name, p] of Object.entries(memory.problems)) {
    if (p.fixed_at || states.has(name) || !finished.has(p.step)) continue;
    // A step can complete while a formerly readable file falls outside the new scan.
    if (p.file && readOnPartialRun && !readOnPartialRun.has(p.file)) continue;
    p.fixed_at = now;
    fixed.push({ title: p.title, file: p.file, severity: p.severity, first_seen: p.first_seen, fixed_at: now });
  }
  return { states, fixed };
}
