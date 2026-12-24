/**
 * Context graph — a joined, cross-file view of a project, built ONLY from real import/require statements.
 * Every edge is traceable to a line (the import that created it); nothing is guessed and no model is asked.
 * This is the deterministic, proof-based realisation of "look at all the files and understand how they relate",
 * used to rank findings by blast radius and to surface orphan files and import cycles.
 *
 * Scope (first increment): JavaScript/TypeScript and Python import resolution. Other languages contribute nodes
 * (files) with no edges until a resolver exists. Dynamic/computed imports are reported, never assumed.
 */
import { readSource, isTest, type SourceFile } from "../health/source.ts";

export interface GraphEdge { from: string; to: string; line: number }
export interface ContextGraph {
  nodes: string[]; // every scanned source file (posix-relative)
  edges: GraphEdge[]; // A imports B, both inside the project
  externals: string[]; // bare specifiers resolved to a package, not expanded
  unresolved: { from: string; spec: string; line: number }[]; // a relative/dotted import that pointed nowhere
  dynamic: { from: string; line: number }[]; // import()/__import__ with a non-literal argument — not followed
  orphans: string[]; // source files nothing imports (not entry points, tests or config)
  cycles: string[][]; // import cycles, each the files in the loop
  hubs: { file: string; importers: number }[]; // files an outsized share of the project depends on
  truncated: boolean; // the source scan hit its file cap
}

const JS = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".tsx", ".jsx"]);
const JS_EXTS = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".cjs"];
const ext = (f: string) => { const i = f.lastIndexOf("."); return i < 0 ? "" : f.slice(i); };
const dir = (f: string) => { const i = f.lastIndexOf("/"); return i < 0 ? "" : f.slice(0, i); };
const ENTRY = /(^|\/)(index|main|cli|app|server|__init__|setup|conftest)\.[a-z]+$/i;
const CONFIG_EXT = new Set([".json", ".css", ".scss", ".html", ".ejs", ".hbs", ".sql"]);

/** Normalise "a/b/../c" → "a/c" without touching the filesystem. */
function norm(p: string): string {
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") { if (out.length && out[out.length - 1] !== "..") out.pop(); else out.push(".."); }
    else out.push(seg);
  }
  return out.join("/");
}

/** Resolve a JS/TS relative specifier to a file in the set, trying extensions and /index. */
function resolveJs(spec: string, from: string, set: Set<string>): string | null {
  const base = norm(`${dir(from)}/${spec}`);
  if (set.has(base)) return base;
  for (const e of JS_EXTS) if (set.has(base + e)) return base + e;
  for (const e of JS_EXTS) if (set.has(`${base}/index${e}`)) return `${base}/index${e}`;
  return null;
}

/** Resolve a Python module path (possibly relative with leading dots) to a file in the set. */
function resolvePy(spec: string, from: string, set: Set<string>): string | null {
  let baseDir: string, rest: string;
  const dots = spec.match(/^\.+/)?.[0].length ?? 0;
  if (dots > 0) {
    let d = dir(from);
    for (let i = 1; i < dots; i++) d = dir(d); // each extra dot climbs one package level
    baseDir = d; rest = spec.slice(dots).replace(/\./g, "/");
  } else { baseDir = ""; rest = spec.replace(/\./g, "/"); }
  const base = norm(`${baseDir}/${rest}`.replace(/\/$/, ""));
  if (!base) return null;
  if (set.has(`${base}.py`)) return `${base}.py`;
  if (set.has(`${base}/__init__.py`)) return `${base}/__init__.py`;
  return null;
}

/** Pull import specifiers (with line numbers) out of one file, by language. */
function specifiers(f: SourceFile): { spec: string; line: number; dynamic?: boolean }[] {
  const e = ext(f.file), out: { spec: string; line: number; dynamic?: boolean }[] = [];
  const lineOf = (index: number) => f.text.slice(0, index).split("\n").length;
  if (JS.has(e)) {
    for (const re of [
      /\b(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g, // import x from 'y' / export … from 'y'
      /\bimport\s*['"]([^'"]+)['"]/g, // bare side-effect import 'y'
      /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, // require('y')
      /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, // dynamic import('y') with a literal
    ]) for (const m of f.text.matchAll(re)) out.push({ spec: m[1]!, line: lineOf(m.index!) });
    for (const m of f.text.matchAll(/\bimport\s*\(\s*(?!['"])/g)) out.push({ spec: "", line: lineOf(m.index!), dynamic: true }); // import(variable)
  } else if (e === ".py") {
    for (const m of f.text.matchAll(/^[ \t]*from\s+(\.*[\w.]*)\s+import\b/gm)) if (m[1]) out.push({ spec: m[1], line: lineOf(m.index!) });
    for (const m of f.text.matchAll(/^[ \t]*import\s+([\w.]+(?:\s*,\s*[\w.]+)*)/gm))
      for (const one of m[1]!.split(",")) out.push({ spec: one.trim(), line: lineOf(m.index!) });
    for (const m of f.text.matchAll(/\b__import__\s*\(\s*(?!['"])/g)) out.push({ spec: "", line: lineOf(m.index!), dynamic: true });
  }
  return out;
}

/** Build the cross-file context graph for a project folder. Reads only the tracked/real source, runs nothing. */
export async function contextGraph(root: string): Promise<ContextGraph> {
  const files = await readSource(root);
  const truncated = files.length >= 5000;
  const set = new Set(files.map((f) => f.file));
  const nodes = [...set].sort();
  const edges: GraphEdge[] = [], externalsSet = new Set<string>();
  const unresolved: ContextGraph["unresolved"] = [], dynamic: ContextGraph["dynamic"] = [];

  for (const f of files) {
    const e = ext(f.file);
    for (const { spec, line, dynamic: dyn } of specifiers(f)) {
      if (dyn) { dynamic.push({ from: f.file, line }); continue; }
      const relative = spec.startsWith(".");
      const target = e === ".py" ? resolvePy(spec, f.file, set) : relative ? resolveJs(spec, f.file, set) : null;
      if (target && target !== f.file) edges.push({ from: f.file, to: target, line });
      else if (target) { /* self-import, ignore */ }
      else if (relative || (e === ".py" && spec.startsWith("."))) unresolved.push({ from: f.file, spec, line }); // pointed inside but nowhere
      else externalsSet.add(spec.split("/")[0]!.replace(/^@[^/]+\/.*/, (s) => s)); // bare → a package
    }
  }

  // reverse adjacency: who imports a given file
  const importersOf = new Map<string, Set<string>>();
  for (const n of nodes) importersOf.set(n, new Set());
  for (const { from, to } of edges) importersOf.get(to)!.add(from);

  // blast radius = transitive set of files that reach `file` through imports (memoised DFS on the reverse graph)
  const reach = new Map<string, Set<string>>();
  const blast = (file: string): Set<string> => {
    const cached = reach.get(file); if (cached) return cached;
    const seen = new Set<string>(); reach.set(file, seen); // set before recursing so a cycle terminates
    for (const up of importersOf.get(file) ?? []) { if (!seen.has(up)) { seen.add(up); for (const t of blast(up)) seen.add(t); } }
    return seen;
  };

  const isCode = (f: string) => (JS.has(ext(f)) || ext(f) === ".py") && !CONFIG_EXT.has(ext(f));
  const orphans = nodes.filter((n) => isCode(n) && !isTest(n) && !ENTRY.test(n) && (importersOf.get(n)?.size ?? 0) === 0).sort();

  const hubs = nodes.map((n) => ({ file: n, importers: blast(n).size })).filter((h) => h.importers >= Math.max(3, Math.ceil(nodes.length * 0.1)))
    .sort((a, b) => b.importers - a.importers).slice(0, 10);

  // cycles: DFS on the forward graph, record a back-edge loop
  const forward = new Map<string, string[]>();
  for (const n of nodes) forward.set(n, []);
  for (const { from, to } of edges) forward.get(from)!.push(to);
  const cycles: string[][] = [], seen = new Set<string>(), seenCycle = new Set<string>();
  const stack: string[] = [], onStack = new Set<string>();
  const dfs = (n: string) => {
    seen.add(n); stack.push(n); onStack.add(n);
    for (const t of forward.get(n) ?? []) {
      if (onStack.has(t)) { const loop = stack.slice(stack.indexOf(t)); const key = [...loop].sort().join(">"); if (!seenCycle.has(key)) { seenCycle.add(key); cycles.push(loop); } }
      else if (!seen.has(t)) dfs(t);
    }
    stack.pop(); onStack.delete(n);
  };
  for (const n of nodes) if (!seen.has(n)) dfs(n);

  return { nodes, edges, externals: [...externalsSet].sort(), unresolved, dynamic, orphans, cycles, hubs, truncated };
}

/** Importers (blast radius) of one file — how many files break if it breaks. For attaching `impact` to a finding. */
export function blastRadius(graph: ContextGraph, file: string): number {
  const up = new Map<string, Set<string>>();
  for (const n of graph.nodes) up.set(n, new Set());
  for (const { from, to } of graph.edges) up.get(to)?.add(from);
  const seen = new Set<string>(), walk = (f: string) => { for (const u of up.get(f) ?? []) if (!seen.has(u)) { seen.add(u); walk(u); } };
  walk(file);
  return seen.size;
}
