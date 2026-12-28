import { unityRoot, generatedUnity } from "../agent/unity-scope.ts";
import { lstat, readdir, readFile } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { CodePlace } from "../../contracts/health.ts";

export interface SourceFile { file: string; text: string; lines: string[] }
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", "coverage", "vendor", "mtool-output", "mtool-recipes", "test-results"]);
const TEXT = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".tsx", ".jsx", ".vue", ".svelte", ".html", ".ejs", ".hbs", ".css", ".scss", ".json", ".sql", ".py", ".php", ".rb"]);
const MARKUP = new Set([".tsx", ".jsx", ".html", ".vue", ".svelte", ".ejs", ".hbs", ".js", ".php"]);
/** Packed copies of a program, such as dist-electron or server-dist. */
export const BUILT = /^dist[-_.]|[-_.]dist$|^release$|^\.qa|^site-packages$/;
export const isTest = (file: string) => /(^|\/)(tests?|__tests__|e2e|fixtures|examples|samples)\/|\.(test|spec)\.[a-z]+$/i.test(file);

export async function readSource(root: string): Promise<SourceFile[]> {
  return (await readWithReceipt(root)).files;
}
export async function readWithReceipt(root: string) {
  const unity = unityRoot(root);
  let seen=0, excluded=0, limited=false;
  const files: SourceFile[] = [];
  const walk = async (folder: string): Promise<void> => {
    for (const name of (await readdir(folder)).sort()) {
      if (unity && folder === root && generatedUnity.has(name)) {excluded++;continue;}
      if (SKIP.has(name) || BUILT.test(name)) {excluded++;continue;}
      if (files.length >= 5000) {limited=true;break;}
      const path = join(folder, name), info = await lstat(path);
      if (info.isFile()) seen++;
      if (info.isDirectory()) await walk(path);
      else if (info.isFile() && (TEXT.has(extname(name)) || (unity && name.endsWith(".cs"))) && info.size < 500_000 && !/^(package-lock|\.env)/.test(name)) {
        const text = await readFile(path, "utf8");
        files.push({ file: relative(root, path).split(sep).join("/"), text, lines: text.split(/\r?\n/) });
      }
    }
  };
  await walk(root);
  return {files,receipt:{seen,read:files.map(f=>f.file),excluded,limited,unity}};
}

export function placeAt(files: SourceFile[], file: string, line: number, certainty: CodePlace["certainty"] = "exact"): CodePlace | null {
  const found = files.find((f) => f.file === file);
  if (!found || line < 1 || line > found.lines.length) return null;
  const first_line = Math.max(1, line - 2);
  return { file, line, first_line, lines: found.lines.slice(first_line - 1, line + 2), certainty };
}

/** The first line of a pattern outside tests. */
export function search(files: SourceFile[], pattern: RegExp, only: (file: string) => boolean = (f) => !isTest(f)): CodePlace[] {
  return files.filter((f) => only(f.file)).flatMap((f) => f.lines.flatMap((l, i) => (pattern.test(l) ? [placeAt(files, f.file, i + 1)!] : [])));
}

/** Turns a path from a tool or a stack trace into a path of the project, or null for foreign code. */
export function ownFile(root: string, folder: string, path: string): string | null {
  const clean = path.replace(/^file:\/\/\/?(?=[A-Za-z]:)/, "").replace(/^file:\/\//, "");
  const file = relative(root, isAbsolute(clean) ? clean : resolve(folder, clean)).split(sep).join("/");
  return file.startsWith("..") || isAbsolute(file) || file.includes("node_modules/") ? null : file;
}

const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const attribute = (html: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(html)?.[1] ?? "";

/**
 * Finds the source of an element that the browser showed. Built pages do not carry line numbers, so the
 * tag, its classes, its names and its text are compared with every place that writes such a tag.
 */
export function locateMarkup(files: SourceFile[], html: string): CodePlace | null {
  const tag = /^<([a-z][\w-]*)/i.exec(html.trim())?.[1];
  if (!tag) return null;
  const opening = html.slice(0, html.indexOf(">") + 1 || undefined);
  const inner = html.slice(opening.length).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  // A name such as "Open evidence: working-1" is often built from a fixed beginning and a variable.
  const fixed = (t: string) => t.split(/[:\d]/)[0]!.trim();
  const named: [string, number][] = [
    [attribute(opening, "id"), 6], [attribute(opening, "data-testid"), 6], [attribute(opening, "name"), 4], [attribute(opening, "placeholder"), 4], [attribute(opening, "src").split("/").at(-1)!.replace(/-[\w-]{8}(\.\w+)$/, "$1"), 4],
    ...([[fixed(attribute(opening, "aria-label")), 5]] as [string, number][]).filter(([t]) => t.length > 3),
    ...attribute(opening, "class").split(/\s+/).map((c): [string, number] => [c, 2]),
  ];
  const usable = named.filter(([t]) => t), words = fixed(inner).slice(0, 40);
  let best: { score: number; file: string; line: number } | null = null, second = 0;
  const start = new RegExp(`<${escape(tag)}(?=[\\s>/]|$)`, "i");
  for (const f of files.filter((x) => MARKUP.has(extname(x.file)) && !isTest(x.file))) {
    f.lines.forEach((l, i) => {
      if (!start.test(l)) return;
      const block = f.lines.slice(i, i + 12).join("\n").slice(l.search(start));
      // Names must stand in this tag. A neighbour a few lines below has its own.
      const own = block.slice(0, block.indexOf("<", 1) + 1 || undefined);
      const has = (t: string, where: string) => new RegExp(`(?<![\\w-])${escape(t)}(?![\\w-])`).test(where);
      const score = usable.reduce((sum, [t, weight]) => sum + (has(t, own) ? weight : 0), 0) + (words.length > 3 && has(words, block) ? 3 : 0);
      if (!best || score > best.score) { second = best?.score ?? 0; best = { score, file: f.file, line: i + 1 }; } else second = Math.max(second, score);
    });
  }
  const b = best as { score: number; file: string; line: number } | null;
  // The browser shows one element for several lines when the same component is written twice.
  // One matching class or text is enough only when no other line fits at all.
  return b && b.score > second && (b.score >= 4 || (second === 0 && b.score >= 2)) ? placeAt(files, b.file, b.line, "likely") : null;
}
