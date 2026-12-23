import { cp, lstat, mkdtemp, readdir, readFile, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import type { CodeLocation, NewProposal } from "../../contracts/investigation.ts";

const SOURCE = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".vue", ".svelte", ".html", ".py", ".sql", ".go", ".rb", ".php", ".java", ".kt", ".cs", ".rs"]);
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", "venv", ".venv", "__pycache__", "coverage", "target", "vendor"]);
const MAX_BYTES = 500_000;
const MAX_FILES = 5000;
const CONTEXT = 3;
const posix = (path: string) => path.split(sep).join("/");
const isSecret = (path: string) => /^\.env(\.|$)|\.(pem|key|p12|pfx)$/i.test(basename(path));

async function sourceFiles(root: string, folders: string[]): Promise<string[]> {
  const files: string[] = [];
  const walk = async (path: string): Promise<void> => {
    if (files.length >= MAX_FILES) return;
    const info = await lstat(path).catch(() => null);
    if (!info || info.isSymbolicLink()) return;
    if (info.isFile()) { if (SOURCE.has(extname(path)) && info.size <= MAX_BYTES) files.push(path); return; }
    if (!info.isDirectory() || SKIP.has(basename(path))) return;
    for (const name of (await readdir(path)).sort()) await walk(join(path, name));
  };
  for (const folder of folders) await walk(resolve(root, folder));
  return files;
}

/** Rewrites text with a token pattern and remembers where each character came from. */
function normalize(text: string, tokens: RegExp): { text: string; at: number[] } {
  let out = "";
  const at: number[] = [];
  let last = 0;
  const copy = (from: number, to: number) => { for (let i = from; i < to; i++) { out += text[i]; at.push(i); } };
  for (const m of text.matchAll(tokens)) {
    copy(last, m.index);
    out += /^\s/.test(m[0]) ? " " : "?";
    at.push(m.index);
    last = m.index + m[0].length;
  }
  copy(last, text.length);
  return { text: out, at };
}
const SPACES = /\s+/g;
/** Placeholders differ between drivers: $1, %s, %(name)s, :name. Some drivers send the values themselves. */
const PLACEHOLDERS = /\s+|\$\d+|%\(\w+\)s|%s|(?<![:\w]):[a-z_]\w*|\b\d+(?:\.\d+)?\b/gi;
const VALUES = new RegExp(`'(?:[^']|'')*'|${PLACEHOLDERS.source}`, "gi");

function location(file: string, text: string, from: number, to: number, match: CodeLocation["match"], id: string): CodeLocation {
  const lines = text.split(/\r?\n/);
  const line = (index: number) => text.slice(0, index).split("\n").length;
  const start_line = line(from), end_line = line(to);
  const first_line = Math.max(1, start_line - CONTEXT);
  return { id, file, start_line, end_line, first_line, lines: lines.slice(first_line - 1, end_line + CONTEXT), match };
}

/** Finds where a SQL statement is written. Without a match, offers lines that share a name with the evidence. */
export async function findStatement(root: string, folders: string[], statement: string, names: string[]): Promise<CodeLocation[]> {
  const files = await Promise.all((await sourceFiles(root, folders)).map(async (path) => ({ file: posix(relative(root, path)), text: await readFile(path, "utf8") })));
  const found: CodeLocation[] = [];
  if (statement.trim()) {
    for (const [source, sent] of [[SPACES, SPACES], [PLACEHOLDERS, VALUES]] as const) {
      const wanted = normalize(statement.trim(), sent).text;
      if (wanted.length < 12) break;
      for (const { file, text } of files) {
        const n = normalize(text, source);
        const index = n.text.indexOf(wanted);
        if (index >= 0) found.push(location(file, text, n.at[index]!, n.at[index + wanted.length - 1]!, "statement", `c${found.length + 1}`));
      }
      if (found.length) return found.slice(0, 5);
    }
  }
  const scored = files.flatMap(({ file, text }) => {
    let offset = 0;
    return text.split("\n").map((line) => {
      const from = offset;
      offset += line.length + 1;
      return { file, text, from, to: from + line.length, score: names.filter((n) => line.includes(n)).length };
    }).filter((l) => l.score).sort((a, b) => b.score - a.score).slice(0, 2);
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, 5).map((l, i) => location(l.file, l.text, l.from, l.to, "mention", `c${i + 1}`));
}

/** Returns the changed text of one source file. Never writes to the project. */
export async function applyChange(root: string, folders: string[], change: Pick<NewProposal, "file" | "before" | "after">): Promise<string> {
  const path = resolve(root, change.file);
  const inside = (child: string, parent: string) => { const r = relative(parent, child); return r !== "" && !r.startsWith("..") && !r.includes(`..${sep}`) && resolve(parent, r) === child; };
  if (!folders.some((f) => inside(path, resolve(root, f)))) throw new Error(`${change.file} is not in the source folders of this project`);
  if (!SOURCE.has(extname(path)) || isSecret(path)) throw new Error(`${change.file} is not a source file`);
  const info = await lstat(path).catch(() => null);
  if (!info?.isFile() || (await realpath(path)) !== join(await realpath(resolve(root)), relative(resolve(root), path))) throw new Error(`${change.file} is not a source file inside the source folders`);
  const bytes = await readFile(path);
  const text = bytes.toString("utf8");
  if (!Buffer.from(text).equals(bytes)) throw new Error(`${change.file} is not saved as UTF-8, so changing it could damage it`);
  if (!change.before) throw new Error("The original text is missing");
  // Forms and models send \n. A file with Windows line endings keeps its own.
  const own = (part: string) => (/\r\n/.test(text) && !/(^|[^\r])\n/.test(text) ? part.replace(/\r?\n/g, "\r\n") : part);
  const before = own(change.before), after = own(change.after);
  const first = text.indexOf(before);
  if (first < 0) throw new Error(`The original text was not found in ${change.file}`);
  if (text.indexOf(before, first + 1) >= 0) throw new Error(`The original text appears more than once in ${change.file}. Include more lines`);
  if (before === after) throw new Error("The change changes nothing");
  return text.slice(0, first) + after + text.slice(first + before.length);
}

/** Temporary copy of the source folders. Installed packages are linked, secret files are left out. */
export async function copyProject(root: string, folders: string[]): Promise<{ root: string; remove: () => Promise<void> }> {
  const copy = await realpath(await mkdtemp(join(tmpdir(), "mtool-copy-")));
  const remove = () => rm(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const links = new Set<string>(["node_modules"]);
  try {
    for (const folder of folders) {
      await cp(resolve(root, folder), join(copy, folder), {
        recursive: true,
        filter: (path) => {
          if (["node_modules", ".venv", "venv"].includes(basename(path))) { links.add(relative(root, path)); return false; }
          return ![".git", "mtool-output", "coverage"].includes(basename(path)) && !isSecret(path);
        },
      });
    }
    for (const link of links) {
      if (await lstat(join(root, link)).catch(() => null)) await symlink(join(root, link), join(copy, link), "junction");
    }
    return { root: copy, remove };
  } catch (error) { await remove(); throw error; }
}

/** Unified diff with one hunk, which is all that a single replacement can produce. */
export function lineDiff(file: string, before: string, after: string): string {
  const a = before.split("\n"), b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const from = Math.max(0, start - CONTEXT);
  const tail = a.slice(endA, endA + CONTEXT);
  if (endA + CONTEXT >= a.length && tail.at(-1) === "") tail.pop();
  const head = a.slice(from, start);
  const removed = a.slice(start, endA), added = b.slice(start, endB);
  return [`--- ${file}`, `+++ ${file}`, `@@ -${from + 1},${head.length + removed.length + tail.length} +${from + 1},${head.length + added.length + tail.length} @@`,
    ...head.map((l) => ` ${l}`), ...removed.map((l) => `-${l}`), ...added.map((l) => `+${l}`), ...tail.map((l) => ` ${l}`)].join("\n") + "\n";
}
