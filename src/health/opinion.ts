import type { HealthProblem } from "../../contracts/health.ts";
import { askJson, type Budget } from "../team/client.ts";
import { isTest, placeAt, type SourceFile } from "./source.ts";
import type { Found } from "./tools.ts";

const LENSES = {
  "senior backend engineer and database administrator": /\.(sql|[cm]?[jt]s|py)$/, "application security engineer": /\.([cm]?[jt]sx?|sql|py|html)$/, "staff frontend engineer and product designer": /\.(tsx|jsx|vue|svelte|html|css)$/,
  "site reliability engineer and principal engineer": /\.([cm]?[jt]s|py)$/, "QA engineer": /\.([cm]?[jt]sx?|py)$/,
};
const MAX_TEXT = 45_000;

const prompt = (lens: string) => `You are a very experienced ${lens} in a strict code review. Find up to five real mistakes that the listed tool findings do not contain.
Report only what the given code shows. "quote" must be copied exactly from one single line of the named file. Do not praise. Do not report style.
"failure" names a concrete input or situation and the wrong result. "fix" says what to change at this line.
JSON: {"remarks": [{"title": string, "file": string, "quote": string, "failure": string, "fix": string, "severity": "problem" or "warning"}]}. Use an empty list when you find nothing.`;

/** A remark counts only when its quoted line exists. That stops invented places, not wrong opinions, so the area stays "opinion". */
export function readRemarks(raw: unknown, lens: string, files: SourceFile[]): Found[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 5).flatMap((r: Record<string, unknown>): Found[] => {
    if (["title", "file", "quote", "failure", "fix"].some((k) => typeof r?.[k] !== "string" || !(r[k] as string).trim())) return [];
    const file = files.find((f) => f.file === r.file), quote = (r.quote as string).trim();
    const line = file && quote.length > 5 ? file.lines.findIndex((l) => l.includes(quote)) : -1;
    if (line < 0) return [];
    return [{ area: "opinion", severity: r.severity === "problem" ? "problem" : "warning", title: (r.title as string).slice(0, 200), why: (r.failure as string).slice(0, 600), fix: (r.fix as string).slice(0, 600), place: placeAt(files, file!.file, line + 1, "likely"), more_places: [], evidence: [`Opinion of the AI as ${lens}. Not tested`] }];
  });
}

export async function opinions(files: SourceFile[], known: Found[] | HealthProblem[], budget: Budget, signal: AbortSignal, say: (t: string) => void): Promise<{ found: Found[]; failed: string[] }> {
  const found: Found[] = [], failed: string[] = [];
  for (const [lens, pattern] of Object.entries(LENSES)) {
    let size = 0;
    // Recent mistakes gather in the code that decides things, so files with branches and calls come first.
    const chosen = files.filter((f) => pattern.test(f.file) && !isTest(f.file) && f.text.length < 30_000).map((f) => ({ f, weight: (f.text.match(/\b(if|await|catch|query|fetch|throw)\b/g) ?? []).length })).sort((a, b) => b.weight - a.weight).filter(({ f }) => (size += f.text.length) < MAX_TEXT).map(({ f }) => ({ file: f.file, text: f.text }));
    if (!chosen.length) continue;
    say(`The AI reads ${chosen.length} files as ${lens}`);
    try { found.push(...await askJson(prompt(lens), { tool_findings: known.map((k) => ({ title: k.title, file: k.place?.file, line: k.place?.line })), files: chosen }, budget, signal, (a) => readRemarks(a.remarks, lens, files))); }
    catch (e) { failed.push(`${lens}: ${(e as Error).message}`); }
  }
  return { found, failed };
}
