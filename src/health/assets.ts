/** Pictures, icons and logos that pages and the README name, but that are not in the project. */
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { BUILT, isTest, placeAt, type SourceFile } from "./source.ts";
import type { AreaReport, Found } from "./tools.ts";

const SKIP = new Set(["node_modules", ".git", "vendor", ".venv", "venv", "mtool-output"]);
const PICTURE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp)$/i;
const REFERENCE = /<(?:img|link|source|image)\b[^>]*?\s(?:src|href)\s*=\s*["']([^"']+)["']/gi;

async function everyFile(root: string): Promise<{ files: string[]; complete: boolean; built: boolean }> {
  const files: string[] = []; let built = false;
  const walk = async (folder: string): Promise<void> => {
    for (const d of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (files.length >= 60_000) return;
      if (d.isDirectory()) { if (BUILT.test(d.name) || ["dist", "build"].includes(d.name)) built = true; if (!SKIP.has(d.name)) await walk(join(folder, d.name)); }
      else files.push(`/${relative(root, join(folder, d.name)).split(sep).join("/")}`);
    }
  };
  await walk(root);
  return { files, complete: files.length < 60_000, built };
}

export async function missingPictures(root: string, files: SourceFile[]): Promise<Found[]> {
  const readme = (await readdir(root)).find((n) => /^readme\.md$/i.test(n));
  const pages = files.filter((f) => /\.(html|jsx|tsx|vue|svelte)$/.test(f.file) && !isTest(f.file));
  if (readme) { const text = await readFile(join(root, readme), "utf8"); pages.push({ file: readme, text, lines: text.split(/\r?\n/) }); }
  const wanted = pages.flatMap((f) => [...f.text.matchAll(REFERENCE)].map((m) => ({ f, raw: m[1]!, tag: f.text.slice(m.index, f.text.indexOf(">", m.index) + 1), line: f.text.slice(0, m.index + m[0].length).split("\n").length })))
    .filter(({ raw, tag }) => !/\s(?:th:|v-bind:|:|data-th-|\[)(?:src|href)/i.test(tag) && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|@|~)|[{}<>$%]|\*/i.test(raw) && PICTURE.test(raw.split(/[?#]/)[0]!));
  if (!wanted.length) return [];
  const all = await everyFile(root);
  if (!all.complete) return []; // a file that was not listed could be the one
  const lower = all.files.map((x) => x.toLowerCase()), found = new Map<string, Found>();
  for (const { f, raw, line } of wanted) {
    let path = raw.split(/[?#]/)[0]!; try { path = decodeURI(path); } catch { /* compare it as written */ }
    path = `/${path.split("/").filter((p) => p && p !== "." && p !== "..").join("/")}`;
    if (/^\/(?:dist|build|_next|_nuxt|storage|uploads|media)\//i.test(path)) continue; // made or filled while the program runs
    if (all.files.some((x) => x.endsWith(path))) continue;
    const other = all.files[lower.findIndex((x) => x.endsWith(path.toLowerCase()))], place = placeAt([f], f.file, line), old = found.get(path);
    if (old) { old.more_places.push({ file: f.file, line }); continue; }
    const logo = /logo|brand|icon/i.test(path);
    found.set(path, { area: "structure", severity: other ? "warning" : "problem", evidence: [other ? `The file is named ${other.slice(1)}` : `No file in the project ends with ${path}`], more_places: [], place,
      title: other ? `A picture is written with different capital letters: ${raw}` : `${logo ? "A logo or icon" : "A picture"} is missing: ${raw}`,
      why: other ? "It works on Windows and breaks on a Linux server." : "Visitors see a broken picture.", fix: other ? "Write the name exactly like the file." : "Add the file, or correct the path." });
  }
  return [...found.values()];
}

export async function withPictures(report: AreaReport, root: string, files: SourceFile[]): Promise<AreaReport> {
  const more = await missingPictures(root, files), problems = [...report.problems, ...more];
  if (!more.length) return report;
  return { problems, result: { area: report.result.area, status: "problems", message: `${problems.length} finding${problems.length === 1 ? "" : "s"}` } };
}
