import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { parseEnv } from "node:util";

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
}
/** The project cannot be tested safely or at all. The message says what to change. */
export class InitError extends Error {}

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage", "test", "tests", "__tests__", "e2e", "docs", "mtool-output", "mtool-recipes"]);
const CODE = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx"]);
const posix = (p: string) => p.split(sep).join("/");

async function files(folder: string, depth = 6): Promise<string[]> {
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
const isPrivate = (name: string, value: string) => /(KEY|SECRET|TOKEN|PASS|PASSWORD|WEBHOOK|DSN|CREDENTIALS?|SID)$/i.test(name) || /^(SMTP|MAIL|EMAIL|TWILIO|STRIPE|AWS|SENDGRID|RESEND)_/i.test(name) || /^\w+:\/\/[^/\s]*@/.test(value);

/** Places in the code that always use one fixed database. Running those would write to the real one. */
export function fixedDatabase(text: string): number | null {
  const lines = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).split("\n");
  for (const [i, raw] of lines.entries()) {
    const line = raw.replace(/(^|\s)\/\/.*$/, "");
    if (/process\.env|import\.meta\.env/.test(line)) continue;
    // An address with a variable host or port is built while the program runs, so it is not one fixed database.
    const url = /["'`]postgres(?:ql)?:\/\/([^"'`]+)/i.exec(line)?.[1];
    if (url && !/\$\{/.test(url.split("@").at(-1)!.split("/")[0]!)) return i + 1;
    if (/\bhost\s*:\s*["'`]/.test(line) && /\b(database|password|user)\s*:/.test(lines.slice(Math.max(0, i - 5), i + 6).join("\n"))) return i + 1;
  }
  return null;
}

/** Turns simple scripts into the program they start, so that stopping it is certain. */
export function direct(script: string): string[] | null {
  const m = /^\s*(?:(?:cross-env\s+)?(?:\w+=\S+\s+)*)?(?:node|nodemon)\s+((?:--[\w-]+(?:=\S+)?\s+)*)([^\s&|;<>-][^\s&|;<>]*)\s*$/.exec(script);
  return m ? ["node", ...m[1]!.split(/\s+/).filter((f) => f && !/^--(watch|env-file|inspect)/.test(f)), m[2]!] : null;
}

export async function detect(folder: string): Promise<Detection> {
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new InitError(`The folder ${folder} does not exist`);
  const read = (name: string) => readFile(join(folder, name), "utf8").catch(() => null);
  const packageText = await read("package.json");
  if (!packageText) throw new InitError(`${folder} has no package.json. Automatic setup works for Node.js projects only. For another language, write mtool.manifest.json by hand`);
  let pkg: { name?: string; scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try { pkg = JSON.parse(packageText); } catch { throw new InitError("package.json is not valid JSON"); }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts = pkg.scripts ?? {};
  const all = await files(folder);
  const code = await Promise.all(all.filter((f) => CODE.has(extname(f))).map(async (path) => ({ file: posix(relative(folder, path)), text: await readFile(path, "utf8") })));

  if (!["pg", "postgres", "@prisma/client", "sequelize", "knex", "typeorm", "drizzle-orm", "pg-promise"].some((d) => d in deps)) {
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
  const script = ["start", "serve", "dev"].find((s) => scripts[s]);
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
    const rank = (f: string) => (/(schema|init|create|tables|structure|database|setup)/i.test(basename(f)) ? 0 : /(seed|data|insert|sample)/i.test(basename(f)) ? 2 : 1);
    setup_sql = all.filter((f) => extname(f).toLowerCase() === ".sql" && !/(drop|down|rollback|query|queries)/i.test(basename(f))).map((f) => posix(relative(folder, f))).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }
  const seed = command(/^(db[:_-])?seed$/i);
  if (seed) setup.push(["npm", "run", seed]);
  if (!setup.length && !setup_sql.length) notes.push("No schema or migration was found. That is fine if the app creates its tables when it starts");
  if ("vite" in deps && start[0] === "npm") notes.push("If the page and the API run as two servers, start one command that serves both");
  return { folder, name: pkg.name || basename(folder), start, setup_sql, setup, env, disabled, notes };
}
