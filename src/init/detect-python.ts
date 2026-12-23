import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";
import { parseEnv } from "node:util";
import { databaseVariable, files, fixedDatabase, InitError, isPrivate, posix, sqlFiles, type Detection } from "./detect.ts";

const DRIVERS = /^\s*(psycopg|psycopg2|psycopg2-binary|asyncpg|pg8000|databases|sqlmodel|sqlalchemy|tortoise-orm)\b/im;
export async function requirementsOf(folder: string): Promise<string | null> {
  const texts = await Promise.all(["requirements.txt", "pyproject.toml", "Pipfile"].map((f) => readFile(join(folder, f), "utf8").catch(() => "")));
  const all = texts.join("\n").replace(/["'],?/g, "\n");
  return all.trim() ? all : null;
}
export const isPythonServer = (requirements: string | null) => !!requirements && DRIVERS.test(requirements) && /^\s*(fastapi|flask)\b/im.test(requirements);

/** The FastAPI or Flask app of a folder, with the same safety rules as for Node.js. */
export async function detectPython(folder: string): Promise<Detection> {
  if (![".venv", "venv", "env"].some((d) => existsSync(join(folder, d, process.platform === "win32" ? "Scripts" : "bin")))) throw new InitError(`The Python packages are not installed. In ${folder} run "python -m venv .venv" and install requirements.txt in it first`);
  const all = (await files(folder)).filter((f) => !/(^|[\\/])(\.?venv|env|__pycache__|site-packages)[\\/]/.test(relative(folder, f)));
  const code = await Promise.all(all.filter((f) => extname(f) === ".py").map(async (f) => ({ file: posix(relative(folder, f)), text: await readFile(f, "utf8") })));
  for (const { file, text } of code) {
    const line = fixedDatabase(text);
    if (line) throw new InitError(`${file}, line ${line} always connects to one fixed database. A test would write to your real data, so Mtool does not start it. Read the connection from os.environ["DATABASE_URL"] instead`);
    if (/load_dotenv\([^)]*override\s*=\s*True/.test(text)) throw new InitError(`${file} loads .env with override=True. That would replace the temporary database with your real one. Remove the option first`);
  }
  const apps = code.flatMap(({ file, text }) => [...text.matchAll(/^(\w+)\s*(?::\s*\w+\s*)?=\s*(FastAPI|Flask)\(/gm)].map((m) => ({ file, name: m[1]!, kind: m[2]! }))).sort((a, b) => a.file.split("/").length - b.file.split("/").length);
  if (!apps.length) throw new InitError('No line such as "app = FastAPI()" was found');
  const app = apps[0]!, module = app.file.replace(/\.py$/, "").replace(/\/__init__$/, "").replaceAll("/", ".");
  const start = app.kind === "FastAPI" ? ["python", "-m", "uvicorn", `${module}:${app.name}`, "--host", "127.0.0.1", "--port", "{port}"] : ["python", "-m", "flask", "--app", `${module}:${app.name}`, "run", "--port", "{port}"];

  const own: Record<string, string> = {};
  for (const name of [".env.example", ".env.sample", ".env"]) { const text = await readFile(join(folder, name), "utf8").catch(() => null); if (text) Object.assign(own, parseEnv(text)); }
  for (const { text } of code) {
    for (const m of text.matchAll(/(?:environ(?:\.get)?|getenv)\s*[[(]\s*["'](\w+)["'](?:\s*,\s*["']([^"']*)["'])?/g)) own[m[1]!] ??= m[2] ?? "";
    // Names of a pydantic settings class are variables in capital letters.
    if (/BaseSettings/.test(text)) for (const m of text.matchAll(/^\s+(\w+)\s*:\s*[\w[\] |.]+(?:=\s*["']([^"']*)["'])?/gm)) if (/database|db_|postgres|secret|key|token|password/i.test(m[1]!)) own[m[1]!.toUpperCase()] ??= m[2] ?? "";
  }
  const env: Record<string, string> = {}, disabled: string[] = [];
  for (const [name, value] of Object.entries(own).sort(([a], [b]) => a.localeCompare(b))) {
    // SQLAlchemy names its driver in the address, such as postgresql+asyncpg.
    const driver = /^postgresql\+\w+(?=:\/\/)/.exec(value)?.[0], part = driver ? "{database_url}" : databaseVariable(name, value);
    if (driver) env[name] = `${driver}://{db_user}:{db_password}@{db_host}:{db_port}/{db_name}`;
    else if (part) { if (name !== "DATABASE_URL") env[name] = part; }
    else if (isPrivate(name, value)) { env[name] = "mtool-disabled"; disabled.push(name); }
  }
  const setup = existsSync(join(folder, "alembic.ini")) ? [["python", "-m", "alembic", "upgrade", "head"]] : existsSync(join(folder, "migrations", "alembic.ini")) ? [["python", "-m", "flask", "--app", `${module}:${app.name}`, "db", "upgrade"]] : [];
  const setup_sql = setup.length ? [] : sqlFiles(folder, all);
  const notes = setup.length || setup_sql.length ? [] : ["No schema or migration was found. That is fine if the app creates its tables when it starts"];
  return { folder, name: basename(folder), start, setup_sql, setup, env, disabled, notes };
}
