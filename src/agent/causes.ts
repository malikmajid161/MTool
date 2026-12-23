import { existsSync } from "node:fs";
import { join, posix as p } from "node:path";
import type { SourceFile } from "../health/source.ts";
import type { Found } from "../health/tools.ts";

const MISSING_FILE = /(?:Failed to resolve import|Cannot find module|Could not resolve|Can't resolve)\s+["']([^"']+)["'](?:\s+(?:from|imported from|in)\s+["']([^"']+)["'])?/, MISSING_PYTHON = /ModuleNotFoundError: No module named ['"]([\w.]+)['"]/;
type Item = { step: string; problem: Found };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const plain = (t: string) => t.replace(/\d+/g, "#").replace(/["'`][^"'`]*["'`]/g, "'…'").replace(/\s+/g, " ").trim().slice(0, 160);

/** The first folder on the way to this file that does not exist, or the file itself. */
function gone(root: string, path: string): string | null {
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) { const part = parts.slice(0, i).join("/"); if (!existsSync(join(root, part))) return part; }
  return null;
}
/** The import that fails can belong to a file deeper than the test, so its writer is searched when the message does not name it. */
function missingOf(text: string, root: string, files: SourceFile[], base: string): { what: string; kind: "file" | "package" | "python"; from: SourceFile | null; line: number } | null {
  const python = MISSING_PYTHON.exec(text);
  if (python) return { what: python[1]!.split(".")[0]!, kind: "python", from: null, line: 0 };
  const m = MISSING_FILE.exec(text);
  if (!m) return null;
  const wanted = m[1]!.replace(/\?.*$/, ""), named = m[2]?.replaceAll("\\", "/");
  const from = files.find((f) => named && (f.file === named || f.file === p.join(base, named) || (f.file.endsWith(`/${named}`) && f.text.includes(m[1]!)))) ?? files.find((f) => f.text.includes(m[1]!)) ?? null;
  const line = from ? from.lines.findIndex((l) => l.includes(m[1]!)) + 1 : 0;
  if (!wanted.startsWith(".")) return { what: wanted.split("/").slice(0, wanted.startsWith("@") ? 2 : 1).join("/"), kind: "package", from, line };
  if (!from) return null;
  const what = gone(root, p.normalize(p.join(p.dirname(from.file), wanted)));
  return what && !what.startsWith("..") ? { what, kind: "file", from, line } : null;
}

/**
 * Many failures with one cause become one finding, with everything that it stops.
 * Without this a missing folder looks like fifty bugs.
 */
export function joinCauses(items: Item[], root: string, files: SourceFile[], bases: string[]): Item[] {
  const rest: Item[] = [], missing = new Map<string, { items: Item[]; info: NonNullable<ReturnType<typeof missingOf>> }>(), same = new Map<string, Item[]>();
  for (const item of items) {
    const { problem } = item;
    if (problem.area !== "tests" && problem.area !== "interface" && problem.area !== "types") { rest.push(item); continue; }
    const text = [problem.title, ...problem.evidence, problem.place?.lines[problem.place.line - problem.place.first_line] ?? ""].join("\n");
    let info: ReturnType<typeof missingOf> = null;
    for (const b of ["", ...bases]) { info = missingOf(text, root, files, b); if (info) break; }
    if (info) { const k = `${info.kind}:${info.what}`, g = missing.get(k); if (g) g.items.push(item); else missing.set(k, { items: [item], info }); continue; }
    if (problem.area === "tests" && problem.evidence[0] && !problem.place) { const k = plain(problem.evidence[0]); same.set(k, [...(same.get(k) ?? []), item]); continue; }
    rest.push(item);
  }
  const stopped = (list: Item[]) => list.map((i) => i.problem.title.replace(/^Test fails: /, "").replace(/\s*\[.*$/, "")).slice(0, 12);
  for (const { items: list, info } of missing.values()) {
    const { what, kind, from, line } = info, first = Math.max(1, line - 2);
    rest.push({ step: list[0]!.step, problem: {
      area: list[0]!.problem.area, severity: "problem", title: kind === "file" ? `${what} is missing, and ${plural(list.length, "check")} cannot start without it` : `The package ${what} is not installed, and ${plural(list.length, "check")} cannot start without it`,
      why: "These failures have one cause. They say nothing yet about the code behind them.",
      fix: kind === "file" ? `Bring ${what} back, or correct the import. If it is kept outside of Git, write into the README how to get it.` : kind === "python" ? `Add ${what} to requirements.txt and install it.` : `Run npm install, or add ${what} to package.json.`,
      place: from && line ? { file: from.file, line, first_line: first, lines: from.lines.slice(first - 1, line + 2), certainty: "exact" } : null, evidence: [`Stopped: ${stopped(list).join(", ")}${list.length > 12 ? ` and ${list.length - 12} more` : ""}`], more_places: [],
    } });
  }
  for (const list of same.values()) {
    if (list.length < 3) { rest.push(...list); continue; }
    const one = list[0]!.problem;
    rest.push({ step: list[0]!.step, problem: { ...one, title: `${plural(list.length, "test")} fail with the same message: ${one.evidence[0]!.slice(0, 120)}`, why: "The same message in several tests usually has one cause.", fix: "Correct one of them first, then run the others again.", evidence: [one.evidence[0]!, `Tests: ${stopped(list).join(", ")}`] } });
  }
  return rest;
}
