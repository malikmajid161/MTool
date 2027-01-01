import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import type { AreaResult, HealthArea } from "../../contracts/health.ts";
import { ANY_CODE, foreign, isTest, markdownPages, placeAt, search, type SourceFile } from "./source.ts";
import type { AreaReport, Found, Part } from "./tools.ts";

const CODE = /\.[cm]?[jt]sx?$/;
const code = (f: SourceFile) => !foreign(f) && CODE.test(f.file) && !isTest(f.file) && !/\.d\.ts$/.test(f.file);
const anyCode = (f: SourceFile) => !foreign(f) && ANY_CODE.test(f.file) && !isTest(f.file) && !/\.d\.ts$/.test(f.file);
const UNREAD = "No program code was found in a language that this check can read";
/** SQL at the start of a text, in capitals or in small letters. "Select a file from the list" is prose. */
const SQL = /^\s*(?:SELECT\b[\s\S]+?\bFROM\b|INSERT\s+INTO\b|UPDATE\s+\S+\s+SET\b|DELETE\s+FROM\b|select\b[\s\S]+?\bfrom\b|insert\s+into\b|update\s+\S+\s+set\b|delete\s+from\b)/;
/** The end of a text after which a value is expected: `name = `, `name = '`, `LIKE '%`, `VALUES (1, `. */
const WANTS_VALUE = /(?:=|<|>|\bLIKE|\bVALUES\s*\([^)]*[(,]|\bVALUES\s*\()\s*['"]?%?$/i;
/** Where source code joins a value into SQL text. Table names and lists of placeholders are left alone, because they are often safe. */
export function joinedSql(file: string, text: string): number[] {
  const at: number[] = [], line = (i: number) => text.slice(0, i).split("\n").length;
  if (/\.py$/.test(file)) {
    let before = "", end = -1; // Python joins texts that stand next to each other
    for (const m of text.matchAll(/#[^\n]*|(?<!\w)([fF][rR]?|[rR][fF]?|[bBuU])?("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/g)) {
      if (!m[2]) continue;
      const q = /^("""|''')/.test(m[2]) ? 3 : 1, own = m[2].slice(q, -q), body = end >= 0 && !text.slice(end, m.index).trim() ? before + own : own, after = text.slice(m.index + m[0].length, m.index + m[0].length + 80);
      const start = body.length - own.length;
      before = body; end = m.index + m[0].length;
      if (!SQL.test(body)) continue;
      const slots = /f/i.test(m[1] ?? "") ? /(?<!\{)\{(?!\{)/g : /^\s*%\s*[\w({]/.test(after) ? /%(?:\(\w+\))?[sdr]/g : /^\s*\.format\(/.test(after) ? /\{\w*\}/g : null;
      const inside = slots && [...body.matchAll(slots)].some((s) => s.index >= start && WANTS_VALUE.test(body.slice(0, s.index)));
      if (inside || (WANTS_VALUE.test(body) && /^\s*\+\s*[a-z_]/.test(after))) at.push(line(m.index));
    }
  } else {
    if (/\.go$/.test(file)) for (const m of text.matchAll(/\bSprintf\(\s*(["`])((?:(?!\1)[\s\S])*)\1\s*,/g)) if (SQL.test(m[2]!) && [...m[2]!.matchAll(/%[sv]/g)].some((s) => WANTS_VALUE.test(m[2]!.slice(0, s.index)))) at.push(line(m.index));
    if (/\.php$/.test(file)) for (const m of text.matchAll(/"((?:\\.|[^"\\])*)"/g)) if (SQL.test(m[1]!) && [...m[1]!.matchAll(/\{?\$[a-zA-Z_]/g)].some((s) => WANTS_VALUE.test(m[1]!.slice(0, s.index)))) at.push(line(m.index));
    if (/\.php$/.test(file)) for (const m of text.matchAll(/(["'])((?:(?!\1)[^\\\n]|\\.)*)\1\s*\.\s*\$[a-zA-Z_]/g)) if (SQL.test(m[2]!) && WANTS_VALUE.test(m[2]!)) at.push(line(m.index));
    if (/\.(cs|kt|dart)$/.test(file)) for (const m of text.matchAll(/\$?@?"((?:\\.|[^"\\])*)"/g)) { const slot = file.endsWith(".cs") ? (m[0].startsWith("$") ? /\{[a-zA-Z_]/g : null) : /\$\{?[a-zA-Z_]/g; if (slot && SQL.test(m[1]!) && [...m[1]!.matchAll(slot)].some((s) => WANTS_VALUE.test(m[1]!.slice(0, s.index)))) at.push(line(m.index)); }
    for (const m of text.matchAll(/(["'])((?:(?!\1)[^\\\n]|\\.)*)\1\s*\+\s*[a-z_$]/g)) if (SQL.test(m[2]!) && WANTS_VALUE.test(m[2]!)) at.push(line(m.index));
  }
  // A query that grows line by line: q = "SELECT ..."; q += " AND name = '" + name + "'"
  const queries = new Set([...text.matchAll(/([A-Za-z_$][\w$]*)\s*(?::\s*\w+\s*)?=\s*\(?\s*[fFrRbBuU]{0,2}(?:"""|'''|["'`])\s*(?:SELECT|INSERT|UPDATE|DELETE|select|insert|update|delete)\s/g)].map((m) => m[1]!));
  const grows = /^[ \t]*([A-Za-z_$][\w$]*)[ \t]*(?:\+=|=[ \t]*\1[ \t]*\+)[ \t]*(.+)$/gm;
  for (const m of text.matchAll(grows)) if (queries.has(m[1]!) && /(?:=|<|>|\bLIKE)\s*["'%]{0,2}\s*(?:\$?\{\s*[a-z_$]|["'`]\s*\+\s*[a-z_$])/i.test(m[2]!)) at.push(line(m.index + m[0].length));
  return [...new Set(at)].sort((a, b) => a - b);
}
type Draft = Pick<Found, "severity" | "title" | "why" | "fix"> & Partial<Found>;

function collect(area: HealthArea, good: string) {
  const problems: Found[] = [];
  return {
    any: () => problems.length > 0,
    add: (d: Draft) => void problems.push({ area, place: null, evidence: [], more_places: [], ...d }),
    done: (checked = true, absent = ""): AreaReport => ({ problems, result: { area, status: !checked ? "not_checked" : problems.some((p) => p.severity !== "note") ? "problems" : "good", message: !checked ? absent : problems.length ? `${problems.length} finding${problems.length === 1 ? "" : "s"}` : good } satisfies AreaResult }),
  };
}

export interface Column { table: string; name: string; type: string; file: string; line: number; references: boolean; key: boolean }
/** Reads CREATE TABLE statements. Enough for schema files, not a full SQL parser. */
export function readSchema(files: SourceFile[]): { columns: Column[]; indexed: Set<string> } {
  const columns: Column[] = [], indexed = new Set<string>();
  for (const f of files.filter((x) => /\.sql$/i.test(x.file) && !/^samples\//.test(x.file))) {
    const text = f.text.replace(/--.*$/gm, (m) => " ".repeat(m.length));
    for (const m of text.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([\w.]+)"?\s*\(([\s\S]*?)\n?\)\s*;/gi)) {
      const start = m.index + m[0].indexOf("(") + 1;
      let depth = 0, from = 0;
      const body = m[2]!;
      for (let i = 0; i <= body.length; i++) {
        const c = body[i];
        if (c === "(") depth++; else if (c === ")") depth--;
        if (i !== body.length && (c !== "," || depth)) continue;
        const part = body.slice(from, i), offset = from + part.length - part.trimStart().length;
        from = i + 1;
        const keys = /^\s*(?:CONSTRAINT\s+\S+\s+)?(?:PRIMARY\s+KEY|UNIQUE)\s*\(\s*"?(\w+)/i.exec(part);
        if (keys) { indexed.add(`${m[1]}.${keys[1]}`); continue; }
        const col = /^\s*"?(\w+)"?\s+([A-Za-z][\w ]*(?:\([\d, ]+\))?)/.exec(part);
        if (!col || /^(constraint|foreign|check|exclude)$/i.test(col[1]!)) continue;
        const key = /PRIMARY\s+KEY|\bUNIQUE\b/i.test(part);
        if (key) indexed.add(`${m[1]}.${col[1]}`);
        columns.push({ table: m[1]!, name: col[1]!, type: col[2]!.trim(), file: f.file, line: text.slice(0, start + offset).split("\n").length, references: /\bREFERENCES\b/i.test(part), key });
      }
    }
    for (const m of text.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX[\s\S]*?\bON\s+"?([\w.]+)"?\s*(?:USING\s+\w+\s*)?\(\s*"?(\w+)/gi)) indexed.add(`${m[1]}.${m[2]}`);
  }
  return { columns, indexed };
}

export function database(files: SourceFile[]): AreaReport {
  const r = collect("database", "The schema has no known weakness");
  const { columns, indexed } = readSchema(files);
  for (const c of columns) {
    const place = placeAt(files, c.file, c.line);
    if (/^(real|float\d*|double precision)/i.test(c.type) && /(price|total|amount|cost|fee|balance|salary|tax)/i.test(c.name)) r.add({ severity: "problem", title: `Money is stored as ${c.type} in ${c.table}.${c.name}`, why: "This type rounds. Totals become wrong by small amounts that nobody can explain.", fix: `Use NUMERIC(12, 2) for ${c.name}, with a migration for existing rows.`, place });
    if (c.references && !indexed.has(`${c.table}.${c.name}`)) r.add({ severity: "warning", title: `${c.table}.${c.name} points to another table without an index`, why: "Joins and deletes read the whole table, which gets slow as it grows.", fix: `Add: CREATE INDEX ON ${c.table} (${c.name});`, place });
    if (/^timestamp(?! with time zone)(\s|$|\()/i.test(c.type) && !/tz/i.test(c.type)) r.add({ severity: "warning", title: `${c.table}.${c.name} stores a time without its zone`, why: "The same row shows another hour on a server in another country.", fix: `Use TIMESTAMPTZ for ${c.name}.`, place });
  }
  // SQL injection: a value interpolated into the TEXT of a query. Catch it in any template literal that reads
  // like SQL (not only inside a .query(`…`) call — projects often build the string first and pass it later).
  const seen = new Set<string>();
  for (const f of files.filter(code)) for (const m of f.text.matchAll(/`([^`]*\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|FROM|WHERE)\b[^`]*)`/gi)) {
    const sql = m[1]!;
    // It must begin like a query, or like the rest of one. `import x from ${file}` is JavaScript.
    if (!SQL.test(sql) && !/^\s*(?:WHERE|AND|OR|SET|VALUES)\b/.test(sql)) continue;
    // A value position being interpolated — `= ${`, `'${`, `VALUES (… ${`, `LIKE '${`, `WHERE … ${`, `SET … ${`.
    if (!/(?:=\s*'?\$\{|'\$\{|VALUES\s*\([^)]*\$\{|LIKE\s*'?\$\{|\bWHERE\b[^`]*\$\{|\bSET\b[^`]*\$\{)/i.test(sql)) continue;
    const line = f.text.slice(0, m.index).split("\n").length, key = `${f.file}:${line}`;
    if (seen.has(key)) continue; seen.add(key);
    r.add({ severity: "problem", title: "A value is written into the text of a query", why: "A visitor can change the query and read or delete other data (SQL injection).", fix: "Put $1 (or ?) in the text and pass the value in the list of parameters, instead of building the string.", place: placeAt(files, f.file, line) });
  }
  for (const f of files.filter((x) => !isTest(x.file) && ANY_CODE.test(x.file))) for (const line of joinedSql(f.file, f.text)) {
    const key = `${f.file}:${line}`;
    if (seen.has(key)) continue; seen.add(key);
    r.add({ severity: "problem", title: "A value is written into the text of a query", why: "A visitor can change the query and read or delete other data (SQL injection).", fix: !CODE.test(f.file) && !f.file.endsWith(".py") ? "Use a prepared statement: put a placeholder (? or @name) in the text and pass the value separately." : f.file.endsWith(".py") ? "Put %s (or ?) in the text and pass the value as the second argument of execute(), instead of building the string." : "Put $1 (or ?) in the text and pass the value in the list of parameters, instead of building the string.", place: placeAt(files, f.file, line) });
  }
  const query = /["'`]\s*(?:SELECT\b[^"'`]+?\bFROM\b|INSERT\s+INTO\b|UPDATE\s+\S+\s+SET\b|DELETE\s+FROM\b|select\b[^"'`]+?\bfrom\b|insert\s+into\b|update\s+\S+\s+set\b|delete\s+from\b)/;
  return r.done(columns.length > 0 || r.any() || files.some((f) => ANY_CODE.test(f.file) && !isTest(f.file) && query.test(f.text)), "No SQL schema or query was found");
}

export function reliability(files: SourceFile[]): AreaReport {
  const r = collect("reliability", "Outside calls have time limits and errors are not hidden");
  const own = files.filter(code), server = own.filter((f) => /createServer\(|express\(\)|fastify\(|\.listen\(/.test(f.text));
  for (const f of own) {
    for (const m of f.text.matchAll(/catch\s*(?:\(\s*\w*\s*\))?\s*\{\s*\}/g)) r.add({ severity: "warning", title: "An error is caught and thrown away", why: "The failure leaves no trace, so nobody can find it later.", fix: "Handle the error, log it, or write in a comment why it may be ignored.", place: placeAt(files, f.file, f.text.slice(0, m.index).split("\n").length) });
    const outside = [...f.text.matchAll(/\bfetch\(\s*[`"']https?:\/\/(?!127\.|localhost)/g)];
    if (outside.length && !/AbortSignal|signal\s*:/.test(f.text)) r.add({ severity: "warning", title: "A call to another service has no time limit", why: "When that service hangs, this program hangs with it.", fix: "Add { signal: AbortSignal.timeout(10_000) } to the call.", place: placeAt(files, f.file, f.text.slice(0, outside[0]!.index).split("\n").length) });
    const pool = /new\s+(?:pg\.)?Pool\(/.exec(f.text);
    if (pool && !/\.on\(\s*["']error["']/.test(f.text)) r.add({ severity: "warning", title: "A lost database connection can stop the whole app", why: "The pool reports such an error as an event. Node.js ends the program when nobody listens.", fix: 'Add pool.on("error", (error) => console.error(error)).', place: placeAt(files, f.file, f.text.slice(0, pool.index).split("\n").length) });
  }
  if (server.length && !own.some((f) => /SIGTERM/.test(f.text))) r.add({ severity: "note", title: "The server does not react to a stop signal", why: "A new release cuts off requests that are still running.", fix: "On SIGTERM, stop taking requests, finish the open ones, close the database, then end.", place: (() => { const f = server[0]!; return placeAt(files, f.file, Math.max(1, f.lines.findIndex((l) => /createServer\(|\.listen\(/.test(l)) + 1)); })() });
  // The same mistake in other languages. A name such as "ignored", or a comment, says that it is on purpose.
  for (const f of files.filter((x) => anyCode(x) && !code(x))) {
    const empty = f.file.endsWith(".py") ? /^[ \t]*except\b(?![^\n]*(?:ImportError|KeyboardInterrupt))[^\n:#]*:[ \t]*(?:\n[ \t]+)?pass[ \t]*$/gm : /\bcatch\s*\((?![^)]*(?:\b(?:ignored?|expected|_)\s*\)|Cancell?ed|Interrupted))[^)]*\)\s*\{\s*\}/g;
    for (const m of f.text.matchAll(empty)) r.add({ severity: "warning", title: "An error is caught and thrown away", why: "The failure leaves no trace, so nobody can find it later.", fix: "Handle the error, log it, or write in a comment why it may be ignored.", place: placeAt(files, f.file, f.text.slice(0, m.index).split("\n").length + (/^\s*\n/.test(m[0]) ? 1 : 0)) });
  }
  return r.done(files.some((f) => anyCode(f) && /\.(?:[cm]?[jt]sx?|py|java|kt|cs|php|dart|cpp|cc|swift)$/.test(f.file)), UNREAD);
}

/** npm keeps one lock file for all packages of a workspace. */
/** The folders that pnpm-workspace.yaml lists. */
function pnpmPackages(folder: string): string[] {
  const file = join(folder, "pnpm-workspace.yaml");
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, "utf8").split(/\r?\n/), at = lines.findIndex((l) => /^packages:/.test(l)), names: string[] = [];
  for (const l of at < 0 ? [] : lines.slice(at + 1)) { const name = /^\s*-\s*['"]?([^'"#\s]+)/.exec(l)?.[1]; if (name) names.push(name); else if (/^\S/.test(l) && !l.startsWith("#")) break; }
  return names;
}
function inWorkspace(all: Part[], part: Part): boolean {
  return all.some((top) => {
    const own = (top.pkg as { workspaces?: string[] | { packages?: string[] } }).workspaces, list = [...(Array.isArray(own) ? own : own?.packages ?? []), ...pnpmPackages(top.folder)];
    const path = part.folder.slice(top.folder.length + 1).replaceAll("\\", "/");
    return part !== top && part.folder.startsWith(top.folder) && list.some((w) => new RegExp(`^${w.replace(/^\.\//, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("**", "\u0000").replaceAll("*", "[^/]+").replaceAll("\u0000", ".+")}$`).test(path));
  });
}

/** A library for others: its lock file never reaches the people who install it. */
const published = (p: Part) => { const x = p.pkg as { name?: string; version?: string; private?: boolean; files?: unknown }; return !x.private && !!x.name && !!x.version && !!x.files; };

export async function delivery(root: string, all: Part[], files: SourceFile[]): Promise<AreaReport> {
  const r = collect("delivery", "Tests run on every push and installs are repeatable");
  const flows = await readdir(join(root, ".github", "workflows")).catch(() => []);
  const elsewhere = [".gitlab-ci.yml", "azure-pipelines.yml", "Jenkinsfile", ".circleci"].some((f) => existsSync(join(root, f)));
  if (!flows.length && !elsewhere && (all.length || files.some(anyCode))) r.add({ severity: "warning", title: "No tests run when code is pushed", why: "A broken change reaches everybody before somebody notices.", fix: "Add a workflow in .github/workflows that installs, tests and builds." });
  for (const p of all) {
    const file = `${p.name ? `${p.name}/` : ""}package.json`, f = files.find((x) => x.file === file);
    const at = (text: string) => f ? placeAt(files, file, Math.max(1, f.lines.findIndex((l) => l.includes(text)) + 1)) : null;
    if (Object.keys({ ...p.pkg.dependencies, ...p.pkg.devDependencies }).length && !["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock", "npm-shrinkwrap.json"].some((n) => existsSync(join(p.folder, n))) && !inWorkspace(all, p)) r.add({ severity: published(p) ? "note" : "warning", title: `${file} has no lock file`, why: "Two computers can get different versions, so a bug appears on only one of them.", fix: "Run npm install and commit package-lock.json.", place: at('"dependencies"') });
    for (const [name, v] of Object.entries(p.pkg.dependencies ?? {})) {
      if (/^(\*|latest)$/.test(v)) r.add({ severity: "warning", title: `${name} takes any version`, why: "The next install can bring a version that breaks the app.", fix: "Name a version, such as the one that is installed now.", place: at(`"${name}"`) });
      else if (/(alpha|beta|rc|canary|next)/.test(v)) r.add({ severity: "note", title: `${name} is an unfinished version (${v})`, why: "It can still change or have known faults.", fix: "Check whether a finished version exists. If not, write down why this one is needed.", place: at(`"${name}"`) });
    }
  }
  if (!(await readdir(root)).some((n) => /^(?:change(?:s|log)|history|release[-_ ]?notes|releases|news)(?:\.|$)/i.test(n))) r.add({ severity: "note", title: "There is no list of changes", why: "Users cannot see what a new version does or breaks.", fix: "Start CHANGELOG.md with the first release." });
  return r.done();
}

/** Documentation sites leave out ".md", write ".html", and start addresses at their own top folder. */
function pageExists(root: string, page: string, to: string): boolean {
  const names = (at: string) => [at, at + ".md", at + ".mdx", at.replace(/\.html$/, ".md"), join(at, "index.md"), join(at, "README.md")].some((n) => existsSync(join(root, normalize(n))));
  if (!to.startsWith("/")) return names(join(dirname(page), to));
  // Without a file name it is an address of the published site, which the source cannot tell.
  if (!/\.\w+$/.test(to)) return true;
  for (let top = dirname(page); ; top = dirname(top)) { if (names(join(top, to)) || names(join(top, "public", to)) || names(join(top, "static", to)) || names(join(top, ".vitepress", "public", to)) || (top === "." && (names(join("website", "static", to)) || names(join("site", "static", to)) || names(join("docs", "public", to))))) return true; if (top === ".") return false; }
}
const plain = (address: string) => { try { return decodeURIComponent(address); } catch { return address; } };
/** What the head of a SKILL.md lacks. */
function skillGaps(lines: string[]): string[] {
  const end = lines.indexOf("---", 1);
  if (lines[0] !== "---" || end < 0) return ["name and description"];
  return ["name", "description"].filter((key) => {
    const at = lines.findIndex((l, i) => i > 0 && i < end && l.startsWith(key + ":")), value = at < 0 ? "" : lines[at]!.slice(key.length + 1).trim();
    return !value || (/^[>|][-+]?$/.test(value) && !/^\s+\S/.test(lines[at + 1] ?? ""));
  });
}

/** Some projects name the license in the README or in the package file only. */
async function licenseNamed(root: string, readme: string): Promise<boolean> {
  const read = (n: string) => readFile(join(root, n), "utf8").catch(() => "");
  if (/\blicen[cs]ed under\b|open-sourced software licen[cs]ed|all rights reserved/i.test(await read(readme))) return true;
  for (const n of ["package.json", "composer.json", "Cargo.toml", "pyproject.toml"]) if (/^\s*"?license"?\s*[:=]\s*["{\[]/m.test(await read(n))) return true;
  return false;
}

export async function documents(root: string, all: Part[]): Promise<AreaReport> {
  const r = collect("documents", "The commands and links in the documents exist");
  const readme = (await readdir(root)).find((n) => /^readme(\.|$)/i.test(n));
  if (!readme) { r.add({ severity: "warning", title: "The project has no README", why: "A new developer cannot tell what it is or how to start it.", fix: "Add a README: what it does, for whom, how to start it, what it cannot do." }); return r.done(); }
  if (!(await readdir(root)).some((n) => /^(?:licen[cs]e|copying|unlicense)/i.test(n)) && !(await licenseNamed(root, readme))) r.add({ severity: "note", title: "The project has no license", why: "Others may read the code but may not legally use it.", fix: "Add a LICENSE file, or state in the README that all rights are reserved." });
  const scripts = new Set(all.flatMap((p) => Object.keys(p.pkg.scripts ?? {})));
  const pages = [...new Set([readme, ...(await markdownPages(root))])];
  for (const page of pages) {
    const text = await readFile(join(root, page), "utf8");
    // A guide of a documentation site speaks about the reader's project. A template holds places to fill in.
    if (text.length > 500_000 || /_TEMPLATE/i.test(page)) continue;
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/), main = page === readme || page.startsWith("docs/"), guide = page !== readme && existsSync(join(root, "docs", "package.json"));
    const place = (i: number) => ({ file: page, line: i + 1, first_line: Math.max(1, i), lines: lines.slice(Math.max(0, i - 1), i + 2), certainty: "exact" as const });
    if (/(^|\/)SKILL\.md$/.test(page)) for (const missing of skillGaps(lines)) r.add({ severity: "problem", title: `${page} has no ${missing}`, why: "An agent finds a skill by the name and description at the top of this file. Without them it is never used.", fix: "Start the file with ---, name:, description: and ---, each on its own line.", place: place(0) });
    let fence = "";
    lines.forEach((l, i) => {
      if (main && !guide) for (const m of l.matchAll(/npm run ([\w:-]+)/g)) if (!scripts.has(m[1]!)) r.add({ severity: "problem", title: `${page} names a command that does not exist: npm run ${m[1]}`, why: "A new developer fails at this step.", fix: "Correct the command or add the script to package.json.", place: place(i) });
      // A link inside a code example is an example.
      const mark = /^\s*(`{3,}|~{3,})/.exec(l)?.[1];
      if (mark) { if (!fence) fence = mark; else if (mark.startsWith(fence)) fence = ""; return; }
      if (fence) return;
      for (const m of l.replace(/`[^`]*`/g, "").matchAll(/\]\((?![a-z][a-z+.-]*:|#|<)([^)\s#?]+)/gi)) {
        const to = m[1]!;
        if (/[{}$]/.test(to) || pageExists(root, page, plain(to))) continue;
        r.add({ severity: main ? "problem" : "warning", title: `${page} links to a missing file: ${to}`, why: "The reader reaches nothing.", fix: "Correct or remove the link.", place: place(i) });
      }
    });
  }
  return r.done();
}

const LONG_FILE = 500, LONG_LINE = 220;
export function structure(files: SourceFile[]): AreaReport {
  const r = collect("structure", "Files have a readable size and tests are not switched off");
  const own = files.filter(code), every = files.filter(anyCode);
  const large = every.filter((x) => x.lines.length > LONG_FILE).sort((a, b) => b.lines.length - a.lines.length);
  if (large.length) r.add({ severity: "warning", title: large.length === 1 ? `${large[0]!.file} has ${large[0]!.lines.length} lines` : `${large.length} files have more than ${LONG_FILE} lines`, why: "Large files collect several duties. Changes in them collide and are hard to review.", fix: "Split them by duty. Start with the one that changes most often.", place: placeAt(files, large[0]!.file, 1), more_places: large.slice(1, 20).map((f) => ({ file: f.file, line: 1 })), evidence: large.slice(0, 8).map((f) => `${f.file}: ${f.lines.length} lines`) });
  const dense = every.map((f) => ({ f, long: f.lines.flatMap((l, i) => (l.length > LONG_LINE ? [i + 1] : [])) })).filter((x) => x.long.length >= 5).sort((a, b) => b.long.length - a.long.length);
  if (dense.length) r.add({ severity: "warning", title: `${dense.length} file${dense.length === 1 ? " has" : "s have"} many lines over ${LONG_LINE} characters`, why: "A reviewer cannot see the whole statement, and a change of one word marks the whole line.", fix: "Break long statements. A formatter such as Prettier does it for the whole project.", place: placeAt(files, dense[0]!.f.file, dense[0]!.long[0]!), more_places: dense.slice(1, 20).map((x) => ({ file: x.f.file, line: x.long[0]! })), evidence: dense.slice(0, 5).map((x) => `${x.f.file}: ${x.long.length} long lines`) });
  for (const p of search(files, /\b(?:it|test|describe)\.(only|skip)\(/, isTest)) r.add({ severity: "problem", title: /\.only\(/.test(p.lines.join("")) ? "Only one test runs, the others are switched off" : "A test is switched off", why: "The test run looks good although part of it did not run.", fix: "Remove .only or .skip, or delete the test with a reason.", place: p });
  // Both marks in one file: a document about Git may show one of them.
  for (const f of files.filter((x) => !isTest(x.file))) {
    const at = f.lines.findIndex((l) => /^<{7} \S/.test(l));
    if (at >= 0 && f.lines.some((l, i) => i > at && /^>{7} \S/.test(l))) r.add({ severity: "problem", title: `${f.file} contains an unfinished merge`, why: "Git left both versions in the file. The program cannot read it.", fix: "Keep the right version and delete the lines with <<<<<<<, ======= and >>>>>>>.", place: placeAt(files, f.file, at + 1) });
  }
  const tested = files.filter((f) => isTest(f.file)).map((f) => f.text).join("\n");
  const untested = own.filter((f) => f.lines.length > 40 && /\bexport\s+(default|async|function|class|const)\b/.test(f.text) && !tested.includes(f.file.split("/").at(-1)!.replace(/\.[^.]+$/, "")));
  if (tested && untested.length) r.add({ severity: "warning", title: `${untested.length} source files are named in no test`, why: "A mistake in them is found by users first. They may still be covered through other files.", fix: "Begin with the file that handles money, access or deletion.", place: placeAt(files, untested[0]!.file, 1), more_places: untested.slice(1, 20).map((f) => ({ file: f.file, line: 1 })) });
  return r.done(every.length > 0, UNREAD);
}
