import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { crc32 } from "node:zlib";
import pg from "pg";
import { startPostgres } from "../../environment.ts";
import { placeAt, readSource } from "../../health/source.ts";
import { insideProject } from "../files.ts";
import { field, objects, plural, problem, table, ToolError, type Context, type Outcome, type Tool } from "../types.ts";

const LIMIT = 1000;
const CONNECTION = field("connection", "Connection", { type: "secret", help: "Such as postgres://user:password@localhost:5432/shop. Leave empty to use DATABASE_URL from the project's .env" });
const QUERY = field("query", "Question in SQL", { type: "textarea", help: "Leave empty to see the tables. Changes are refused" });

type Row = Record<string, unknown>;
interface Reader { kind: "PostgreSQL" | "MySQL"; ask: (sql: string, values?: unknown[]) => Promise<Row[]>; close: () => Promise<void> }

async function connectionOf(c: Context): Promise<string> {
  const own = c.inputs.connection?.trim() || (parseEnv(await readFile(join(c.project, ".env"), "utf8").catch(() => "")) as Record<string, string>).DATABASE_URL;
  if (!own) throw new ToolError("Give a connection, or write DATABASE_URL into the .env file of your project");
  return own;
}
/** The password must not appear in a message. */
const hide = (e: unknown, url: string) => { let text = (e as Error).message || (e as { code?: string }).code || "it gave no reason"; try { const p = decodeURIComponent(new URL(url).password); if (p) text = text.replaceAll(p, "[hidden]"); } catch { /* not an address */ } return text; };

/** The database itself refuses changes, so that no trick in the text can get around it. */
export async function openReader(url: string, npm: Context["npm"] | null): Promise<Reader> {
  if (/^postgres(ql)?:/i.test(url)) {
    const client = new pg.Client({ connectionString: url, application_name: "mtool", connectionTimeoutMillis: 8000, statement_timeout: 30_000 });
    await client.connect().catch((e) => { throw new ToolError(`The database did not accept the connection: ${hide(e, url)}`); });
    client.on("error", () => {});
    await client.query("SET default_transaction_read_only = on");
    // A prepared query can hold one command only, so a second one cannot be added behind it.
    return { kind: "PostgreSQL", close: () => client.end(), ask: async (text, values = []) => {
      await client.query("BEGIN READ ONLY");
      try { return (await client.query({ text, values, queryMode: "extended" } as pg.QueryConfig)).rows ?? []; } catch (e) { throw new ToolError(`PostgreSQL says: ${hide(e, url)}`); } finally { await client.query("ROLLBACK"); }
    } };
  }
  if (/^(mysql|mariadb):/i.test(url)) {
    if (!npm) throw new ToolError("Install this tool first, then MySQL works as well");
    const mysql = (await import(pathToFileURL(npm("mysql2", "promise.js")).href)) as { default: { createConnection(o: object): Promise<{ query(sql: string, v?: unknown[]): Promise<[Row[], unknown]>; end(): Promise<void> }> } };
    const u = new URL(url);
    const client = await mysql.default.createConnection({ host: u.hostname, port: Number(u.port) || 3306, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1), connectTimeout: 8000, multipleStatements: false, supportBigNumbers: true, bigNumberStrings: true }).catch((e) => { throw new ToolError(`The database did not accept the connection: ${hide(e, url)}`); });
    await client.query("SET SESSION TRANSACTION READ ONLY");
    return { kind: "MySQL", close: () => client.end(), ask: async (sql, values = []) => {
      if (!/^\s*(select|show|describe|desc|explain|with)\b/i.test(sql) || /\binto\s+(outfile|dumpfile)\b|\banalyze\b/i.test(sql)) throw new ToolError("Only questions are allowed: SELECT, SHOW, DESCRIBE or EXPLAIN");
      await client.query("START TRANSACTION READ ONLY");
      try { return (await client.query(sql, values))[0]; } catch (e) { throw new ToolError(`MySQL says: ${hide(e, url)}`); } finally { await client.query("ROLLBACK"); }
    } };
  }
  throw new ToolError("The connection begins with postgres:// or mysql://");
}

const answer = (rows: Row[]): Outcome => ({ outcome: "info", summary: plural(rows.length, "row"), tables: [objects("Answer", rows.slice(0, LIMIT))], values: Object.fromEntries(Object.entries(rows[0] ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))) as NonNullable<Outcome["values"]> });

const viewer: Tool = {
  id: "database", number: 18, name: "Look into PostgreSQL or MySQL", group: "database", kind: "inside", docs: "https://www.postgresql.org/docs/current/sql-select.html", what: "Shows tables, columns and rows, and answers SQL questions without changing anything",
  needs: { type: "npm", packages: { mysql2: "3.27.0" } },
  fields: [CONNECTION, QUERY, field("expect_rows", "Expected number of rows", { type: "number", help: "Leave empty to only look" })],
  async run(c) {
    const db = await openReader(await connectionOf(c), c.npm);
    try {
      const sql = c.inputs.query?.trim().replace(/;\s*$/, "");
      if (sql) {
        const rows = await db.ask(sql), r = answer(rows), want = c.inputs.expect_rows;
        if (!want) return r;
        const ok = rows.length === Number(want);
        return { ...r, outcome: ok ? "passed" : "failed", problems: ok ? [] : [problem({ area: "database", title: `The database holds ${plural(rows.length, "row")}, not ${want}`, why: "The saved data differs from what the app promised.", fix: "Find the step that writes this data. Mtool's check shows whether the page, the API or the database is wrong.", evidence: [sql] })] };
      }
      const own = db.kind === "PostgreSQL" ? "table_schema NOT IN ('pg_catalog','information_schema')" : "table_schema = DATABASE()";
      const rows = await db.ask(`SELECT table_schema AS "schema", table_name AS "table", column_name AS "column", data_type AS "type", is_nullable AS "empty" FROM information_schema.columns WHERE ${own} ORDER BY 1, 2, ordinal_position`.replaceAll('"', db.kind === "MySQL" ? "`" : '"'));
      const names = [...new Map(rows.map((r) => [`${r.schema}.${r.table}`, r])).values()].slice(0, 50), q = db.kind === "MySQL" ? "`" : '"', id = (t: unknown) => q + String(t).replaceAll(q, q + q) + q;
      const counts = [];
      for (const t of names) counts.push([t.schema, t.table, rows.filter((r) => r.table === t.table && r.schema === t.schema).length, (await db.ask(`SELECT count(*) AS n FROM ${id(t.schema)}.${id(t.table)}`))[0]!.n]);
      return { outcome: "info", summary: `${db.kind} with ${plural(names.length, "table")}`, tables: [table("Tables", ["Schema", "Table", "Columns", "Rows"], counts), objects("Columns", rows)] };
    } finally { await db.close().catch(() => {}); }
  },
};

const sqlite: Tool = {
  id: "sqlite", number: 16, name: "Look into SQLite", group: "database", kind: "inside", docs: "https://www.sqlite.org/lang_select.html", what: "Shows the tables of a SQLite file and answers SQL questions without changing it",
  fields: [field("file", "Database file", { required: true, help: "Inside the project, such as data/app.db" }), QUERY],
  async run(c) {
    const file = await insideProject(c.project, c.inputs.file, "Database file"), { DatabaseSync } = await import("node:sqlite");
    let db;
    try { db = new DatabaseSync(file, { readOnly: true, allowExtension: false }); db.prepare("SELECT count(*) FROM sqlite_master").get(); } catch (e) { throw new ToolError(`This is not a readable SQLite file: ${(e as Error).message}`); }
    try {
      const sql = c.inputs.query?.trim();
      const ask = (text: string) => { try { return db.prepare(text).all() as Row[]; } catch (e) { throw new ToolError(`SQLite says: ${(e as Error).message}`); } };
      // ATTACH could open, or create, a file outside the project.
      if (sql && /\b(attach|detach|vacuum)\b/i.test(sql)) throw new ToolError("ATTACH, DETACH and VACUUM are not allowed");
      if (sql) return answer(ask(sql));
      const tables = ask("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => String(r.name)), id = (t: string) => `"${t.replaceAll('"', '""')}"`;
      return { outcome: "info", summary: `SQLite with ${plural(tables.length, "table")}`, tables: [table("Tables", ["Table", "Columns", "Rows"], tables.map((t) => { const cols = ask(`PRAGMA table_info(${id(t)})`); return [t, cols.map((x) => `${x.name} ${x.type}`).join(", "), ask(`SELECT count(*) AS n FROM ${id(t)}`)[0]!.n]; })), ...tables.slice(0, 1).map((t) => objects(`First rows of ${t}`, ask(`SELECT * FROM ${id(t)} LIMIT 20`)))] };
    } finally { db.close(); }
  },
};

interface Duck { DuckDBInstance: { create(path?: string, o?: object): Promise<{ connect(): Promise<{ run(sql: string): Promise<unknown>; runAndReadAll(sql: string): Promise<{ getRowObjectsJson(): Row[] }>; closeSync(): void }>; closeSync(): void }> } }
const duckdb: Tool = {
  id: "duckdb", number: 17, name: "Ask a CSV, JSON or Parquet file (DuckDB)", group: "database", kind: "inside", docs: "https://duckdb.org/docs/sql/introduction", what: "Treats a data file as a table, so that you can count, group and compare with SQL",
  needs: { type: "npm", packages: { "@duckdb/node-api": "2.0.1-r.2" } },
  fields: [field("file", "Data file", { required: true, help: "Inside the project: .csv, .tsv, .json, .jsonl or .parquet" }), field("query", "Question in SQL", { type: "textarea", default: "SELECT * FROM data LIMIT 20", help: "The table is named data" })],
  async run(c) {
    const file = await insideProject(c.project, c.inputs.file, "Data file"), ending = extname(file).toLowerCase();
    const reader = { ".csv": "read_csv_auto", ".tsv": "read_csv_auto", ".json": "read_json_auto", ".jsonl": "read_json_auto", ".ndjson": "read_json_auto", ".parquet": "read_parquet" }[ending];
    if (!reader) throw new ToolError("Choose a .csv, .tsv, .json, .jsonl or .parquet file");
    const root = c.npm("@duckdb/node-api"), entry = (JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { main?: string }).main ?? "lib/index.js";
    const duck = (await import(pathToFileURL(join(root, entry)).href)) as Duck & { default?: Duck };
    const db = await (duck.DuckDBInstance ?? duck.default!.DuckDBInstance).create(":memory:"), link = await db.connect();
    const ask = async (sql: string) => { try { return (await link.runAndReadAll(sql)).getRowObjectsJson(); } catch (e) { throw new ToolError(`DuckDB says: ${(e as Error).message.split("\n").slice(0, 3).join(" ")}`); } };
    try {
      await ask(`CREATE TABLE data AS SELECT * FROM ${reader}('${file.replaceAll("'", "''")}')`);
      // From here on a question can reach the loaded table only, no other file and no network.
      await ask("SET enable_external_access = false"); await ask("SET lock_configuration = true");
      const columns = await ask("DESCRIBE data"), rows = await ask(c.inputs.query?.trim() || "SELECT * FROM data LIMIT 20"), total = (await ask("SELECT count(*) AS n FROM data"))[0]!.n;
      const r = answer(rows);
      return { ...r, summary: `${basename(file)} has ${total} rows. The answer has ${plural(rows.length, "row")}`, tables: [...r.tables!, table("Columns", ["Column", "Type"], columns.map((x) => [x.column_name, x.column_type]))] };
    } finally { link.closeSync(); db.closeSync(); }
  },
};

/** Flyway's own checksum: CRC32 over the lines without their line ends. */
export const flywayChecksum = (text: string) => { const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/); if (lines.at(-1) === "") lines.pop(); let crc = 0; for (const l of lines) crc = crc32(l, crc); return crc | 0; };
const versionParts = (v: string) => v.split(/[._]/).map(Number);
const byVersion = (a: { version: string }, b: { version: string }) => { const x = versionParts(a.version), y = versionParts(b.version); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };
const DANGERS: [RegExp, string, string, string][] = [
  [/^\s*drop\s+table\b/i, "This migration deletes a table", "Its rows are gone after the release. Going back does not return them.", "Make a backup first, and delete the table in a later release."],
  [/\bdrop\s+column\b/i, "This migration deletes a column", "The old version of the app fails while both versions run, and the values are gone.", "First release code that no longer uses the column. Delete it in a later release."],
  [/\badd\s+(column\s+)?\S+\s+(?!.*\bdefault\b).*\bnot\s+null\b/i, "A required column is added without a value", "The migration fails when the table already has rows.", "Add a DEFAULT, or add the column empty, fill it, and then make it required."],
  [/^\s*truncate\b|^\s*delete\s+from\s+[^\s;]+\s*;/i, "This migration deletes all rows of a table", "The data is gone after the release.", "Check that this is wanted, and make a backup first."],
];
const flyway: Tool = {
  id: "flyway", number: 19, name: "Database changes (Flyway migrations)", group: "database", kind: "inside", docs: "https://documentation.red-gate.com/fd/migrations-271585107.html", what: "Runs all migrations on an empty test database, finds dangerous ones, and compares them with the history of your database",
  fields: [field("folder", "Migration folder", { required: true, default: "db/migration", help: "Files such as V1__create_orders.sql" }), field("try", "Run them on an empty PostgreSQL", { type: "checkbox", default: "true", help: "A temporary database that is deleted afterwards" }), field("connection", "Compare with this database", { type: "secret", help: "PostgreSQL. Optional. It is only read" })],
  async run(c) {
    const folder = await insideProject(c.project, c.inputs.folder, "Migration folder"), names = (await readdir(folder)).filter((n) => /^[VR].*\.sql$/.test(n));
    const wrong = names.filter((n) => !/^(V[\d._]+|R)__.+\.sql$/.test(n)), sources = await readSource(c.project), rel = (n: string) => relative(c.project, join(folder, n)).replaceAll("\\", "/");
    const files = (await Promise.all(names.filter((n) => !wrong.includes(n)).map(async (name) => { const text = await readFile(join(folder, name), "utf8"), v = /^V([\d._]+)__/.exec(name)?.[1] ?? ""; return { name, text, version: v.replaceAll("_", "."), checksum: flywayChecksum(text) }; })));
    const versions = files.filter((f) => f.version).sort(byVersion), order = [...versions, ...files.filter((f) => !f.version).sort((a, b) => a.name.localeCompare(b.name))];
    if (!names.length) throw new ToolError("The folder has no migrations. Their names look like V1__create_orders.sql");
    const problems = wrong.map((n) => problem({ area: "database", title: `Flyway ignores ${n}`, why: "This change never reaches the database.", fix: "Name it V, a number, two underscores and a text, such as V3__add_price.sql.", place: placeAt(sources, rel(n), 1) }));
    versions.forEach((f, i) => { if (i && byVersion(versions[i - 1]!, f) === 0) problems.push(problem({ area: "database", title: `Version ${f.version} exists twice`, why: "Flyway stops before it changes anything.", fix: "Give the newer file the next free number.", place: placeAt(sources, rel(f.name), 1), evidence: [versions[i - 1]!.name, f.name] })); });
    for (const f of order) f.text.split(/\r?\n/).forEach((l, i) => { if (/^\s*--/.test(l)) return; for (const [pattern, title, why, fix] of DANGERS) if (pattern.test(l)) problems.push(problem({ area: "database", severity: "warning", title, why, fix, place: placeAt(sources, rel(f.name), i + 1) })); });
    const states = new Map<string, string>(), tables = [];
    if (c.inputs.try !== "false") {
      c.say("Starting an empty PostgreSQL");
      const test = await startPostgres(), client = new pg.Client({ connectionString: test.url });
      try {
        await client.connect();
        for (const f of order) {
          c.say(`Running ${f.name}`);
          try { await client.query(f.text); states.set(f.name, "works"); } catch (e) {
            const at = Number((e as { position?: string }).position) || 0, line = at ? f.text.slice(0, at).split("\n").length : 1;
            states.set(f.name, "fails");
            problems.push(problem({ area: "database", title: `${f.name} fails: ${(e as Error).message}`, why: "The release stops here, and a new installation cannot be made.", fix: "Correct this line. If the file already ran somewhere, write a new migration instead.", place: placeAt(sources, rel(f.name), line) }));
            break;
          }
        }
        const made = (await client.query("SELECT table_name, string_agg(column_name || ' ' || data_type, ', ' ORDER BY ordinal_position) AS columns FROM information_schema.columns WHERE table_schema = 'public' GROUP BY 1 ORDER BY 1")).rows as Row[];
        tables.push(objects("Tables that the migrations make", made));
      } finally { await client.end().catch(() => {}); await test.stop(); }
    }
    let history: Map<string, Row> | null = null;
    if (c.inputs.connection?.trim()) {
      const db = await openReader(c.inputs.connection.trim(), null);
      try { history = new Map((await db.ask("SELECT version, script, checksum, success, installed_on FROM flyway_schema_history WHERE type = 'SQL' ORDER BY installed_rank")).map((r) => [String(r.script).split("/").at(-1)!, r])); } finally { await db.close(); }
      for (const f of files) { const h = history.get(f.name); if (h && f.version && h.checksum !== null && Number(h.checksum) !== f.checksum) problems.push(problem({ area: "database", title: `${f.name} was changed after it ran`, why: "Flyway refuses the next release, and new databases differ from this one.", fix: "Restore the file from Git, and write the change as a new migration.", place: placeAt(sources, rel(f.name), 1), evidence: [`Checksum in the database ${h.checksum}, now ${f.checksum}`] })); if (h && h.success === false) problems.push(problem({ area: "database", title: `${f.name} failed in this database`, why: "Flyway does nothing until this is repaired.", fix: "Correct the cause, then run flyway repair.", place: placeAt(sources, rel(f.name), 1) })); }
      for (const [name, h] of history) if (h.version && !files.some((f) => f.name === name)) problems.push(problem({ area: "database", title: `${name} ran in this database, but the file is missing`, why: "A new database would be different.", fix: "Bring the file back from Git." }));
    }
    const bad = problems.some((p) => p.severity === "problem");
    return { outcome: bad ? "failed" : "passed", problems, summary: `${plural(files.length, "migration")}${states.size ? `, ${[...states.values()].filter((s) => s === "works").length} ran on an empty database` : ""}${history ? `, ${files.filter((f) => !history.has(f.name)).length} not yet in your database` : ""}`, tables: [table("Migrations", ["File", "Version", "On an empty database", "In your database"], order.map((f) => [f.name, f.version || "repeats", states.get(f.name) ?? "not run", history ? (history.has(f.name) ? "done" : "waiting") : "not compared"])), ...tables] };
  },
};

const prisma: Tool = {
  id: "prisma-studio", number: 20, name: "Edit rows (Prisma Studio)", group: "database", kind: "project", serves: true, docs: "https://www.prisma.io/docs/orm/tools/prisma-studio", what: "Opens your project's data in Prisma Studio, where you can also change it",
  needs: { type: "project", find: (p) => p.some((x) => existsSync(join(x.folder, "node_modules", "prisma"))), hint: "The project does not use Prisma" },
  fields: [CONNECTION],
  async run(c) {
    const base = c.npm("prisma"), folder = join(base, "..", ".."), { bin, version } = JSON.parse(await readFile(join(base, "package.json"), "utf8")) as { bin: { prisma: string }; version: string }, major = Number(version.split(".")[0]), connection = c.inputs.connection?.trim();
    // Version 7 gave the connection its own option, and version 8 renamed both options.
    const options = [...(major >= 8 ? ["--no-browser"] : ["--browser", "none"]), ...(connection && major >= 7 ? [major >= 8 ? "--db" : "--url", connection] : [])];
    const url = await c.serve(["node", join(base, bin.prisma), "studio", "--port", "{port}", ...options], "http://localhost:{port}", { cwd: folder, seconds: 60, ...(connection && { env: { DATABASE_URL: connection } }) });
    return { outcome: "info", url, summary: `Prisma Studio is open at ${url}. Changes there are real` };
  },
};

export const databaseTools: Tool[] = [sqlite, duckdb, viewer, flyway, prisma];
