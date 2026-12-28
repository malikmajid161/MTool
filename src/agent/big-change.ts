/**
 * Decides when a connected project has changed enough to examine it again.
 *
 * It compares two snapshots of the folder instead of counting file-system events: Windows and Linux both lose
 * or merge events when hundreds of files arrive at once, which is exactly the case that matters here.
 * Small edits are not lost: the comparison is always with the version last examined, so they add up.
 */
import { readdir, stat } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import type { ChangeSet } from "../../contracts/workspace.ts";
import { BUILT } from "../health/source.ts";
import { generatedUnity, unityRoot } from "./unity-scope.ts";

export const SKIP_FOLDERS = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", "coverage", "vendor", "mtool-output", "mtool-recipes", "test-results", ".mtool-trash", "__pycache__", ".venv", "venv", ".idea", ".vs", "target", "bin", "obj"]);
const SOURCE = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".tsx", ".jsx", ".vue", ".svelte", ".html", ".ejs", ".hbs", ".css", ".scss", ".sql", ".prisma", ".py", ".php", ".rb", ".go", ".rs", ".java", ".kt", ".cs", ".c", ".cc", ".cpp", ".h", ".dart", ".swift"]);
/** One of these changes what the whole project is or does, so a single change is a big one. */
const KEY = /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|requirements[^/]*\.txt|pyproject\.toml|Pipfile|poetry\.lock|tsconfig[^/]*\.json|vite\.config\.[cm]?[jt]s|next\.config\.[cm]?[jt]s|Dockerfile|docker-compose[^/]*\.ya?ml|compose\.ya?ml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|[^/]+\.prisma|[^/]+\.sql)$|^\.github\/workflows\/[^/]+$/i;
const MAX_FILES = 40_000;

export const ADDED_IS_BIG = 5;
export const TOTAL_IS_BIG = 10;

/** The same folders that an examination leaves out, packaged copies of the program included. */
const skipped = (name: string) => SKIP_FOLDERS.has(name) || BUILT.test(name);
export const isWatched = (file: string) => SOURCE.has(extname(file).toLowerCase()) || KEY.test(file);
export const isIgnored = (file: string) => file.split("/").some((part) => skipped(part));

export type Snapshot = Map<string, string>;

export async function snapshot(root: string): Promise<Snapshot> {
  const all: Snapshot = new Map(), unity = unityRoot(root);
  const walk = async (folder: string): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch((e: Error) => { if (folder === root) throw e; return []; });
    const found: string[] = [];
    for (const d of entries) {
      if (all.size >= MAX_FILES) return;
      const full = join(folder, d.name);
      if (d.isDirectory()) { if (!skipped(d.name) && !(unity && folder === root && generatedUnity.has(d.name))) await walk(full); continue; }
      const file = relative(root, full).split(sep).join("/");
      if (d.isFile() && isWatched(file)) found.push(file);
    }
    // One folder at a time and its files together: asking Windows about files one by one takes many seconds.
    await Promise.all(found.map(async (file) => { const s = await stat(join(root, file)).catch(() => null); /* removed while we looked */ if (s) all.set(file, `${s.size}:${s.mtimeMs}`); }));
  };
  await walk(root);
  return all;
}

export function difference(before: Snapshot, now: Snapshot): ChangeSet & { all: ChangeSet["files"] } {
  const all: ChangeSet["files"] = [];
  for (const [file, mark] of now) { const old = before.get(file); if (old !== mark) all.push({ file, change: old === undefined ? "added" : "changed" }); }
  for (const file of before.keys()) if (!now.has(file)) all.push({ file, change: "deleted" });
  const count = (c: string) => all.filter((x) => x.change === c).length;
  // Key files first, so the shown part of a long list holds what matters.
  all.sort((a, b) => Number(KEY.test(b.file)) - Number(KEY.test(a.file)) || a.file.localeCompare(b.file));
  return { added: count("added"), changed: count("changed"), deleted: count("deleted"), files: all.slice(0, 50), all };
}

const files = (n: number) => `${n} file${n === 1 ? "" : "s"}`;

/** The reason to examine again, or null when the change is small. */
export function bigChange(d: ReturnType<typeof difference>): string | null {
  const total = d.all.length;
  if (d.added >= ADDED_IS_BIG || total >= TOTAL_IS_BIG)
    return [d.added && `${files(d.added)} added`, d.changed && `${files(d.changed)} changed`, d.deleted && `${files(d.deleted)} deleted`].filter(Boolean).join(", ");
  const key = d.all.find((x) => KEY.test(x.file));
  return key ? `${key.file} ${key.change}` : null;
}
