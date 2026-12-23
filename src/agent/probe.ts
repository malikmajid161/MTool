import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isTest, placeAt, type SourceFile } from "../health/source.ts";
import type { Found } from "../health/tools.ts";

/** Where a program takes something from a visitor. */
export interface Route { method: string; path: string; file: string; line: number; query: string[]; body: string[]; html: boolean }
interface Reply { status: number; type: string; text: string; ms: number }
const PATIENCE_MS = 8000, MOST_ROUTES = 60;

const params = (path: string) => [...path.matchAll(/<(?:\w+:)?(\w+)>|:(\w+)|\{(\w+)(?::\w+)?\}/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
const fill = (path: string, values: Record<string, string>) => path.replace(/<(?:\w+:)?(\w+)>|:(\w+)|\{(\w+)(?::\w+)?\}/g, (_, a, b, c) => encodeURIComponent(values[(a ?? b ?? c) as string] ?? "1"));
const names = (text: string, patterns: RegExp[]) => [...new Set(patterns.flatMap((r) => [...text.matchAll(r)].flatMap((m) => m[1]!.split(",").map((x) => x.trim().replace(/[:=].*$/, "").replace(/^\.\.\..*/, "").trim()))))].filter((x) => /^\w+$/.test(x));

/** Reads the routes of Flask, FastAPI, Express and Fastify from the code, with the names of the values they use. */
export function readRoutes(files: SourceFile[], folder = ""): Route[] {
  const found: Route[] = [], own = files.filter((f) => f.file.startsWith(folder) && !isTest(f.file));
  // A router can hang below a prefix that another file names.
  const mounts = new Map<string, string>();
  for (const f of own) {
    for (const m of f.text.matchAll(/\.use\(\s*["'`]([^"'`]+)["'`]\s*,\s*(?:[\w.()]+\s*,\s*)*(\w+)\s*\)/g)) {
      const from = new RegExp(`(?:import\\s+${m[2]}\\s+from\\s+|(?:const|let|var)\\s+${m[2]}\\s*=\\s*require\\(\\s*)["']([^"']+)["']`).exec(f.text)?.[1];
      if (from) mounts.set(join(dirname(f.file), from).replaceAll("\\", "/").replace(/\.[cm]?[jt]s$/, ""), m[1]!);
    }
    for (const m of f.text.matchAll(/(\w+)\s*=\s*(?:Blueprint|APIRouter)\([^)]*?(?:url_)?prefix\s*=\s*["']([^"']+)["']/g)) mounts.set(`${f.file}#${m[1]}`, m[2]!);
  }
  for (const f of own) {
    const python = f.file.endsWith(".py"), heads = python ? [...f.text.matchAll(/^@(\w+)\.(route|get|post|put|patch|delete)\(\s*["']([^"']*)["']([^\n]*)/gm)] : [...f.text.matchAll(/\b(\w+)\.(get|post|put|patch|delete)\(\s*["'`](\/[^"'`]*)["'`]\s*,/g)];
    heads.forEach((m, i) => {
      const code = f.text.slice(m.index, Math.min(heads[i + 1]?.index ?? Infinity, m.index + 6000)), line = f.text.slice(0, m.index).split("\n").length;
      const prefix = python ? mounts.get(`${f.file}#${m[1]}`) ?? "" : mounts.get(f.file.replace(/\.[cm]?[jt]s$/, "")) ?? mounts.get(f.file.replace(/\/index\.[cm]?[jt]s$/, "")) ?? "";
      const methods = m[2] === "route" ? [...(/methods\s*=\s*[[(]([^\])]+)/.exec(m[4] ?? "")?.[1] ?? "GET").matchAll(/[A-Z]+/g)].map((x) => x[0]) : [m[2]!.toUpperCase()];
      const query = python ? names(code, [/request\.args(?:\.get\(|\[)\s*["'](\w+)["']/g]) : names(code, [/req(?:uest)?\.query\.(\w+)/g, /\{([^{}]+)\}\s*=\s*req(?:uest)?\.query/g]);
      const body = python ? names(code, [/(?:request\.(?:json|form)|get_json\([^)]*\)|\bdata|\bbody|\bpayload)(?:\.get\(|\[)\s*["'](\w+)["']/g]) : names(code, [/req(?:uest)?\.body\.(\w+)/g, /\{([^{}]+)\}\s*=\s*req(?:uest)?\.body/g]);
      // FastAPI names the values of the address as parameters of the function.
      if (python && m[2] !== "route") for (const x of (/def\s+\w+\(([^)]*)\)/.exec(code)?.[1] ?? "").split(",")) { const n = /^\s*(\w+)\s*(?::\s*(?:str|int|float|Optional\[str\]|str \| None))/.exec(x)?.[1]; if (n && !params(m[3]!).includes(n)) query.push(n); }
      for (const method of methods.filter((x) => x !== "HEAD" && x !== "OPTIONS")) found.push({ method, path: `${prefix}${m[3]}`.replace(/\/{2,}/g, "/") || "/", file: f.file, line, query: [...new Set(query)], body, html: /render_template_string|make_response|Content-Type["'], *["']text\/html|res\.send\(|HTMLResponse/.test(code) });
    });
  }
  return found.slice(0, MOST_ROUTES);
}

type Spot = { in: "query" | "body" | "path"; name: string };
/**
 * Asks a running copy of the app questions whose answer proves a weakness.
 * Each proof needs two answers that differ in one character only, so that a program that fails for everything is not called weak.
 */
export async function probe(url: string, routes: Route[], files: SourceFile[], folder: string, say: (t: string) => void): Promise<{ problems: Found[]; asked: number; answered: number; silent: string[] }> {
  const problems: Found[] = [], silent: string[] = [];
  let asked = 0, answered = 0;
  const mark = `mtool${randomBytes(4).toString("hex")}`, secret = randomBytes(12).toString("hex");
  // Stands for a file that no visitor may read. It lies beside the program in the copy.
  await writeFile(join(folder, `${mark}.txt`), secret);
  const ask = async (r: Route, spot: Spot | null, value: string, others = "1"): Promise<Reply | null> => {
    const pick = (list: string[], where: Spot["in"]) => Object.fromEntries(list.map((n) => [n, spot?.in === where && spot.name === n ? value : others]));
    const target = new URL(fill(r.path, pick(params(r.path), "path")), url);
    for (const [k, v] of Object.entries(pick(r.query, "query"))) target.searchParams.set(k, v);
    const send = !["GET", "DELETE"].includes(r.method), started = performance.now();
    asked++;
    try {
      const a = await fetch(target, { method: r.method, redirect: "manual", signal: AbortSignal.timeout(PATIENCE_MS), ...(send && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(pick(r.body, "body")) }) });
      return { status: a.status, type: a.headers.get("content-type") ?? "", text: (await a.text()).slice(0, 200_000), ms: performance.now() - started };
    } catch { return null; }
  };
  const same = (a: Reply | null, b: Reply | null) => !!a && !!b && a.status === b.status;
  const repeat = (r: Route, s: Spot, v: string) => `Repeat it: ${r.method} ${r.path} with ${s.in} ${s.name} = ${v}`;

  for (const r of routes) {
    say(`Trying ${r.method} ${r.path}`);
    const normal = await ask(r, null, "1");
    if (!normal) { silent.push(`${r.method} ${r.path}`); continue; }
    answered++;
    const at = (pattern: RegExp) => { const f = files.find((x) => x.file === r.file)!, i = f.lines.findIndex((l, n) => n >= r.line - 1 && n < r.line + 80 && pattern.test(l)); return placeAt(files, r.file, i >= 0 ? i + 1 : r.line); };
    const spots: Spot[] = [...params(r.path).map((name) => ({ in: "path" as const, name })), ...r.query.map((name) => ({ in: "query" as const, name })), ...r.body.map((name) => ({ in: "body" as const, name }))];
    for (const s of spots) {
      // One quote breaks a statement that is glued together. Two quotes are a harmless quote again.
      const one = await ask(r, s, "a'"), two = await ask(r, s, "a''"), plain = await ask(r, s, "a");
      if (one && one.status >= 500 && two && two.status < 500 && plain && plain.status < 500) {
        const again = await ask(r, s, "b'"), and = await ask(r, s, "b''");
        if (again && again.status >= 500 && and && and.status < 500) { problems.push({ area: "security", severity: "problem", title: `A visitor can change the database command of ${r.method} ${r.path}`, why: `The value "${s.name}" becomes part of the SQL text. Somebody can read, change or delete data with it.`, fix: "Give the value to the database as a parameter ($1, %s or ?), and never put it into the text.", place: at(/\b(select|insert|update|delete)\b.*(\$\{|\+|%|f["']|\.format)|f["'].*\b(select|insert|update|delete)\b/i), evidence: [repeat(r, s, "a'"), `One quote: status ${one.status}. Two quotes: status ${two.status}. This happened twice.`], more_places: [] }); continue; }
      }
      let read = false;
      for (const up of ["", "../", "../../", "../../../"]) {
        const a = await ask(r, s, `${up}${mark}.txt`);
        if (a?.text.includes(secret)) { problems.push({ area: "security", severity: "problem", title: `A visitor can read files of the server through ${r.method} ${r.path}`, why: `The value "${s.name}" chooses a file. Mtool put a secret file beside the program and got its content back.`, fix: "Allow only known names, or check that the final path stays inside the one folder that visitors may read.", place: at(/open\(|readFile|send_file|sendFile|createReadStream|FileResponse/), evidence: [repeat(r, s, `${up}${mark}.txt`), "The answer contained the content of the secret file."], more_places: [] }); read = true; break; }
      }
      if (read) continue;
      const script = `<i id=${mark}>x</i>`, shown = await ask(r, s, script);
      if (shown && /text\/html/.test(shown.type) && shown.text.includes(script)) { problems.push({ area: "security", severity: "problem", title: `A link can run foreign code on the page ${r.method} ${r.path}`, why: `The value "${s.name}" is written into the page as it is. A prepared link can act in the name of a signed-in visitor.`, fix: "Show values through a template that escapes them, or escape < > & and quotes.", place: at(/render_template_string|res\.send\(|HTMLResponse|return\s+f?["'`].*</), evidence: [repeat(r, s, script), "The page contained the element unchanged."], more_places: [] }); continue; }
      // A crash counts only when an ordinary value works. The error must also come back a second time.
      if (normal.status < 500) for (const [value, what] of [["", "an empty value"], ["0", "zero"], ["ü'\"\\\u0000", "unusual characters"], ["9".repeat(400), "a very long number"], ["-1", "a negative number"]] as const) {
        const a = await ask(r, s, value);
        if (!a || a.status < 500 || !(await ask(r, s, value).then((b) => same(a, b)))) continue;
        problems.push({ area: "reliability", severity: "problem", title: `${r.method} ${r.path} crashes when ${s.name} is ${what}`, why: "A visitor can cause this by mistake, and gets an error without help.", fix: `Check "${s.name}" before it is used, and answer with status 400 and a clear message.`, place: placeAt(files, r.file, r.line), evidence: [repeat(r, s, value.length > 40 ? `${value.slice(0, 10)}… (${value.length} characters)` : JSON.stringify(value)), `Status ${a.status}. An ordinary value gives status ${normal.status}.`], more_places: [] });
        break;
      }
    }
  }
  return { problems, asked, answered, silent };
}
