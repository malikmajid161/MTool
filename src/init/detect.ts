import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { parseEnv } from "node:util";
import { detectPython, isPythonServer, requirementsOf } from "./detect-python.ts";
import type { PageServer } from "../manifest.ts";

export interface Detection {
  folder: string;
  name: string;
  start: string[];
  setup_sql: string[];
  setup: string[][];
  /** Variables for the app: the temporary database instead of the real one, and no real outside services. */
  env: Record<string, string>;
  /** Names of variables that were replaced so that a test cannot pay, send or publish anything. */
  disabled: string[];
  notes: string[];
  /** Set when the server is in a folder of its own. */
  app_folder?: string;
  /** Set when the page has a server of its own. */
  page?: PageServer;
}
/** The project cannot be tested safely or at all. The message says what to change. */
export class InitError extends Error {}

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage", "test", "tests", "__tests__", "e2e", "docs", "mtool-output", "mtool-recipes", ".venv", "venv", "__pycache__", "site-packages"]);
const CODE = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx"]);
export const posix = (p: string) => p.split(sep).join("/");

export async function files(folder: string, depth = 6): Promise<string[]> {
  const found: string[] = [];
  const walk = async (path: string, left: number) => {
    for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length > 4000) return;
      if (entry.isDirectory()) { if (left && !SKIP.has(entry.name)) await walk(join(path, entry.name), left - 1); }
      else if (entry.isFile()) found.push(join(path, entry.name));
    }
  };
  await walk(folder, depth);
  return found;
}

/** The part of the temporary database that a variable stands for, or null. */
export function databaseVariable(name: string, value = ""): string | null {
  if (/^postgres(ql)?:\/\//i.test(value)) return "{database_url}";
  if (!/(^|_)(DB|DATABASE|POSTGRES|POSTGRESQL|PG|SQL)(_|$)|^PG|^DB/i.test(name)) return null;
  if (/(URL|URI|CONNECTION|CONNECTION_STRING|DSN)$/i.test(name)) return "{database_url}";
  if (/(HOST|SERVER|HOSTNAME)$/i.test(name)) return "{db_host}";
  if (/PORT$/i.test(name)) return "{db_port}";
  if (/(PASS|PASSWORD|PWD)$/i.test(name)) return "{db_password}";
  if (/(USER|USERNAME)$/i.test(name)) return "{db_user}";
  if (/(NAME|DATABASE|DB)$/i.test(name)) return "{db_name}";
  return null;
}
export const isPrivate = (name: string, value: string) => /(KEY|SECRET|TOKEN|PASS|PASSWORD|WEBHOOK|DSN|CREDENTIALS?|SID)$/i.test(name) || /^(SMTP|MAIL|EMAIL|TWILIO|STRIPE|AWS|SENDGRID|RESEND)_/i.test(name) || /^\w+:\/\/[^/\s]*@/.test(value);

/** Places in the code that always use one fixed database. Running those would write to the real one. */
export function fixedDatabase(text: string): number | null {
  const lines = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).split("\n");
  for (const [i, raw] of lines.entries()) {
    const line = raw.replace(/(^|\s)\/\/.*$/, "");
    if (/process\.env|import\.meta\.env|os\.(environ|getenv)|getenv\(/.test(line)) continue;
    // An address with a variable host or port is built while the program runs, so it is not one fixed database.
    const url = /["'`]postgres(?:ql)?(?:\+\w+)?:\/\/([^"'`]+)/i.exec(line)?.[1];
    if (url && !/\$\{/.test(url.split("@").at(-1)!.split("/")[0]!)) return i + 1;
    if (/\bhost\s*:\s*["'`]/.test(line) && /\b(database|password|user)\s*:/.test(lines.slice(Math.max(0, i - 5), i + 6).join("\n"))) return i + 1;
  }
  return null;
}

export function sqlFiles(folder: string, all: string[]): string[] {
  const rank = (f: string) => (/(schema|init|create|tables|structure|database|setup)/i.test(basename(f)) ? 0 : /(seed|data|insert|sample)/i.test(basename(f)) ? 2 : 1);
  return all.filter((f) => extname(f).toLowerCase() === ".sql" && !/(drop|down|rollback|query|queries)/i.test(basename(f))).map((f) => posix(relative(folder, f))).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** Turns simple scripts into the program they start, so that stopping it is certain. */
export function direct(script: string): string[] | null {
  const m = /^\s*(?:(?:cross-env\s+)?(?:\w+=\S+\s+)*)?(?:node|nodemon)\s+((?:--[\w-]+(?:=\S+)?\s+)*)([^\s&|;<>-][^\s&|;<>]*)\s*$/.exec(script);
  return m ? ["node", ...m[1]!.split(/\s+/).filter((f) => f && !/^--(watch|env-file|inspect)/.test(f)), m[2]!] : null;
}

const DATABASE = ["pg", "postgres", "@prisma/client", "sequelize", "knex", "typeorm", "drizzle-orm", "pg-promise"];
interface Package { folder: string; deps: Record<string, string>; scripts: Record<string, string> }
async function packageAt(folder: string): Promise<Package | null> {
  try { const p = JSON.parse(await readFile(join(folder, "package.json"), "utf8")); return { folder, deps: { ...p.dependencies, ...p.devDependencies }, scripts: p.scripts ?? {} }; } catch { return null; }
}

/** The page of a project when another program than the API serves it. */
async function detectPage(root: string, all: Package[], server: Package): Promise<PageServer | undefined> {
  const isPage = (p: Package) => "vite" in p.deps || "react-scripts" in p.deps || (p !== server && "next" in p.deps);
  const page = all.find((p) => p !== server && isPage(p)) ?? (isPage(server) ? server : undefined);
  if (!page) return undefined;
  if (!(await stat(join(page.folder, "node_modules")).catch(() => null))) throw new InitError(`The packages of the page are not installed. Run "npm install" in ${page.folder} first`);
  const folder = posix(relative(root, page.folder)) || ".", urls = new Set<string>(), env: Record<string, string> = {};
  const LOCAL = /https?:\/\/(?:localhost|127\.0\.0\.1):\d+/g;
  const inPage = (f: string) => page !== server || /^(src|client|public)\/|^index\.html$/.test(posix(relative(page.folder, f)));
  for (const f of await files(page.folder)) if (CODE.has(extname(f)) && inPage(f)) for (const m of (await readFile(f, "utf8")).matchAll(LOCAL)) urls.add(m[0]);
  for (const name of [".env.example", ".env", ".env.development", ".env.local"]) {
    const text = await readFile(join(page.folder, name), "utf8").catch(() => null);
    if (text) for (const [k, v] of Object.entries(parseEnv(text))) if (v && /^(VITE_|REACT_APP_|NEXT_PUBLIC_|API)/.test(k) && new RegExp(LOCAL.source).test(v)) { urls.add(new RegExp(LOCAL.source).exec(v)![0]); env[k] = v.replace(LOCAL, "{api}"); }
  }
  const config = (await Promise.all(["vite.config.js", "vite.config.ts", "vite.config.mjs"].map((n) => readFile(join(page.folder, n), "utf8").catch(() => "")))).join("\n");
  for (const m of config.matchAll(LOCAL)) urls.add(m[0]);
  const strip = /["'](\/[\w/-]+)["']\s*:\s*\{[^}]*rewrite[^}]*replace\(\s*\/\^\\\/[\w\\/-]+\/\s*,\s*["']["']/.exec(config)?.[1];
  const start = "vite" in page.deps ? ["npx", "vite", "--port", "{port}", "--strictPort", "--host", "127.0.0.1"] : "next" in page.deps ? ["npx", "next", "dev", "-p", "{port}"] : ["npx", "react-scripts", "start", "--port={port}"];
  return { folder, start, api_urls: [...urls].sort(), ...(strip && { strip }), ...(Object.keys(env).length && { env }) };
}

/** Reads a project, also one whose server and page are in folders of their own. */
export async function detect(root: string): Promise<Detection> {
  if (!(await stat(root).catch(() => null))?.isDirectory()) throw new InitError(`The folder ${root} does not exist`);
  const below = async (folder: string) => (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !SKIP.has(d.name) && !d.name.startsWith(".")).map((d) => join(folder, d.name));
  const folders = [root, ...await below(root), ...await below(join(root, "packages")), ...await below(join(root, "apps"))];
  const all = (await Promise.all(folders.map(packageAt))).filter((p) => p !== null);
  let server = all.find((p) => DATABASE.some((d) => d in p.deps)), python = false;
  if (!server) for (const f of folders) if (isPythonServer(await requirementsOf(f))) { server = { folder: f, deps: {}, scripts: {} }; python = true; break; }
  const found = python ? await detectPython(server!.folder) : await detectServer(server?.folder ?? root), page = server && await detectPage(root, all, server);
  const app_folder = server ? posix(relative(root, server.folder)) : "";
  if (page && page.folder === (app_folder || ".") && found.start[0] !== "node" && !python) throw new InitError('The page and the API start with one command. Add a "start" script that runs only the API, such as "node server.js"');
  return { ...found, folder: root, ...(app_folder && { app_folder, name: basename(root), setup_sql: found.setup_sql.map((f) => `${app_folder}/${f}`) }), ...(page && { page, notes: [...found.notes.filter((n) => !/two servers/.test(n)), `The page has its own server in ${page.folder === "." ? "the project folder" : page.folder}. Mtool starts it as well and connects it to the tested API${page.api_urls.length ? ` instead of ${page.api_urls.join(" and ")}` : ""}`] }) };
}

async function detectServer(folder: string): Promise<Detection> {
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new InitError(`The folder ${folder} does not exist`);
  const read = (name: string) => readFile(join(folder, name), "utf8").catch(() => null);
  const packageText = await read("package.json");
  if (!packageText) throw new InitError(`${folder} has no package.json and no requirements.txt with FastAPI or Flask and a PostgreSQL driver. For another language, write mtool.manifest.json by hand`);
  let pkg: { name?: string; scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try { pkg = JSON.parse(packageText); } catch { throw new InitError("package.json is not valid JSON"); }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts = pkg.scripts ?? {};
  const all = await files(folder);
  const code = await Promise.all(all.filter((f) => CODE.has(extname(f))).map(async (path) => ({ file: posix(relative(folder, path)), text: await readFile(path, "utf8") })));

  if (!DATABASE.some((d) => d in deps)) {
    const other = Object.keys(deps).find((d) => /^(mysql2?|mongoose|mongodb|better-sqlite3|sqlite3)$/.test(d));
    throw new InitError(other ? `This project uses ${other}. Mtool can test PostgreSQL projects only` : "No PostgreSQL package was found in package.json");
  }
  if (Object.keys(pkg.dependencies ?? {}).length && !(await stat(join(folder, "node_modules")).catch(() => null))) throw new InitError(`The packages are not installed. Run "npm install" in ${folder} first`);
  for (const { file, text } of code) {
    const line = fixedDatabase(text);
    if (line) throw new InitError(`${file}, line ${line} always connects to one fixed database. A test would write to your real data, so Mtool does not start it. Read the connection from process.env.DATABASE_URL instead`);
    if (/dotenv[\s\S]{0,80}override\s*:\s*true/.test(text)) throw new InitError(`${file} loads .env with "override: true". That would replace the temporary database with your real one. Remove the option first`);
  }

  const notes: string[] = [];
  // "vite" alone starts the page and not the server.
  const script = ["start", "server", "serve", "start:server", "dev:server", "dev"].find((s) => scripts[s] && !/^\s*(npx\s+)?(vite|react-scripts)\b/.test(scripts[s]));
  const main = ["server.js", "index.js", "app.js", "src/server.js", "src/index.js", "src/app.js", "server/index.js"].find((f) => code.some((c) => c.file === f));
  const start = script ? direct(scripts[script]!) ?? ["npm", "run", script] : main ? ["node", main] : null;
  if (!start) throw new InitError("No start command was found. Add a \"start\" script to package.json");

  // Values are used here to recognise a variable. Only names reach the result.
  const own: Record<string, string> = {};
  for (const name of [".env.example", ".env.sample", ".env"]) { const text = await read(name); if (text) Object.assign(own, parseEnv(text)); }
  for (const { text } of code) for (const m of text.matchAll(/process\.env(?:\.(\w+)|\[["'](\w+)["']\])/g)) own[(m[1] ?? m[2])!] ??= "";
  const env: Record<string, string> = {};
  const disabled: string[] = [];
  for (const [name, value] of Object.entries(own).sort(([a], [b]) => a.localeCompare(b))) {
    const part = databaseVariable(name, value);
    if (part) { if (name !== "DATABASE_URL") env[name] = part; }
    else if (isPrivate(name, value)) { env[name] = "mtool-disabled"; disabled.push(name); }
  }

  const setup: string[][] = [];
  const command = (pattern: RegExp) => Object.keys(scripts).find((s) => pattern.test(s));
  if (all.some((f) => posix(f).endsWith("prisma/schema.prisma"))) setup.push(["npx", "prisma", "db", "push", "--skip-generate"]);
  else { const migrate = command(/^(db[:_-])?(migrate|setup|init|create-tables)([:_-](up|latest|run|deploy))?$/i); if (migrate) setup.push(["npm", "run", migrate]); }
  let setup_sql: string[] = [];
  if (!setup.length) {
    setup_sql = sqlFiles(folder, all);
  }
  const seed = command(/^(db[:_-])?seed$/i);
  if (seed) setup.push(["npm", "run", seed]);
  if (!setup.length && !setup_sql.length) notes.push("No schema or migration was found. That is fine if the app creates its tables when it starts");
  if ("vite" in deps && start[0] === "npm") notes.push("If the page and the API run as two servers, start one command that serves both");
  return { folder, name: pkg.name || basename(folder), start, setup_sql, setup, env, disabled, notes };
}
