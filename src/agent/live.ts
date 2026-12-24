/**
 * Live watch — as a connected project's files change, re-check ONLY the changed file and stream line-level
 * findings within a debounce window. Deterministic and AI-free: it runs Mtool's existing static detectors, so
 * no code is ever sent to a model. Minimal resources: native fs.watch (no polling, no dependency), one changed
 * file re-read per event, never a whole-project rescan.
 *
 * Honest scope: only STATIC, line-placed checks are instant here. Proofs that must run the project (tests,
 * tsc/eslint, service boot, SQLi/XSS probes) are never triggered inline — those stay the on-demand `examine`.
 */
import { watch, type FSWatcher } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { database, reliability, structure } from "../health/signals.ts";
import { contextGraph, blastRadius } from "./context-graph.ts";
import { redact } from "./redact.ts";
import type { SourceFile } from "../health/source.ts";
import type { Found } from "../health/tools.ts";

export interface LiveFinding { file: string; line: number | null; severity: string; title: string; why: string; fix: string; impact?: { importers: number } }
export interface LiveEvent { kind: "watching" | "clear" | "finding" | "count" | "error"; at: string; file?: string; finding?: LiveFinding; count?: number; message?: string }

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", "coverage", "vendor", "mtool-output", "mtool-recipes", "test-results", ".mtool-trash"]);
const CODE = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".tsx", ".jsx", ".py"]);
const WATCHABLE = new Set([...CODE, ".sql", ".json", ".html", ".vue", ".svelte"]);
const now = () => new Date().toISOString();

/** Deterministic router: which static detectors apply to this file, chosen from facts (not an LLM). */
function detectorsFor(file: string, text: string): ((files: SourceFile[]) => { problems: Found[] })[] {
  const e = extname(file), picked: ((files: SourceFile[]) => { problems: Found[] })[] = [];
  if (e === ".sql" || /\bcreate\s+table\b/i.test(text) || /\bselect\b[\s\S]*\bfrom\b/i.test(text)) picked.push(database);
  if (CODE.has(e)) picked.push(reliability, structure);
  return picked;
}

/** Run the applicable static detectors on one file plus a secret-in-source line scan. Returns line findings. */
function checkOneFile(rel: string, text: string): LiveFinding[] {
  const sf: SourceFile = { file: rel, text, lines: text.split(/\r?\n/) };
  const out: LiveFinding[] = [];
  for (const detector of detectorsFor(rel, text)) {
    for (const p of detector([sf]).problems) out.push({ file: rel, line: p.place?.line ?? null, severity: p.severity, title: redact(p.title), why: redact(p.why), fix: redact(p.fix) });
  }
  // Secret-in-source: a line whose content carries a secret-shaped value (reuses redact's tested patterns).
  if (CODE.has(extname(rel))) sf.lines.forEach((l, i) => {
    if (redact(l) !== l) out.push({ file: rel, line: i + 1, severity: "problem", title: "A secret-shaped value is written in the code", why: "Anyone who can read the code can read this value; it also ends up in version history.", fix: "Move it to .env and read it from the environment; rotate the exposed value." });
  });
  return out;
}

/**
 * Start watching `root`. Calls `onEvent` with a `watching` event, then `clear`+`finding`+`count` on each settled
 * change. Stops and releases the watcher when `signal` aborts. Resolves once the watcher is attached (or an error
 * event has been emitted); the stream keeps running until abort.
 */
export function watchProject(root: string, onEvent: (e: LiveEvent) => void, signal: AbortSignal): void {
  const timers = new Map<string, NodeJS.Timeout>();
  let watcher: FSWatcher;
  // Build the cross-file graph ONCE at watch start (not per change — minimal resources) so each finding can
  // carry its blast radius: "this line is broken, and N files import this file". Approximate as of watch start.
  let importers: Map<string, number> | null = null;
  void contextGraph(root).then((g) => { importers = new Map(g.nodes.map((n) => [n, blastRadius(g, n)])); }).catch(() => { /* graph optional; findings still stream without impact */ });
  const stop = () => { for (const t of timers.values()) clearTimeout(t); timers.clear(); try { watcher?.close(); } catch { /* already closed */ } };
  if (signal.aborted) return;
  signal.addEventListener("abort", stop, { once: true });

  const ignored = (rel: string) => rel.split(/[\\/]/).some((seg) => SKIP.has(seg));
  const settle = (rel: string) => {
    const existing = timers.get(rel); if (existing) clearTimeout(existing);
    timers.set(rel, setTimeout(() => void run(rel), 150));
  };
  const run = async (rel: string) => {
    timers.delete(rel);
    if (signal.aborted) return;
    const full = join(root, rel);
    let info; try { info = await stat(full); } catch { onEvent({ kind: "clear", at: now(), file: rel, count: 0 }); return; } // deleted/renamed away
    if (!info.isFile() || info.size >= 500_000) return;
    let text; try { text = await readFile(full, "utf8"); } catch { return; }
    const findings = checkOneFile(rel, text);
    const imp = importers?.get(rel); // blast radius of the changed file, if the graph is ready
    if (imp && imp > 0) for (const f of findings) f.impact = { importers: imp };
    onEvent({ kind: "clear", at: now(), file: rel });
    for (const f of findings) onEvent({ kind: "finding", at: now(), file: rel, finding: f });
    onEvent({ kind: "count", at: now(), file: rel, count: findings.length });
  };

  try {
    watcher = watch(root, { recursive: true }, (_event, name) => {
      if (!name || signal.aborted) return;
      const rel = String(name).split(sep).join("/");
      if (ignored(rel) || !WATCHABLE.has(extname(rel))) return;
      settle(rel);
    });
    watcher.on("error", (e) => onEvent({ kind: "error", at: now(), message: `Live watch stopped: ${(e as Error).message}` }));
    onEvent({ kind: "watching", at: now(), message: `Watching ${relative(process.cwd(), root) || root} for changes` });
  } catch (e) {
    onEvent({ kind: "error", at: now(), message: `Live watch is not available here: ${(e as Error).message}` });
    stop();
  }
}
