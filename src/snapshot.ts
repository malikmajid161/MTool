import pg from "pg";

const NAME = "mtool_snapshot";
const TABLES = `SELECT format('%I.%I', n.nspname, c.relname) AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'mtool_audit', '${NAME}') AND n.nspname NOT LIKE 'pg_toast%' ORDER BY 1`;

async function connected<T>(url: string, work: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url, application_name: "mtool" });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}

/** Remembers every row and counter. The returned function puts them back while the app keeps running. */
export const takeSnapshot = (url: string): Promise<() => Promise<void>> => connected(url, async (c) => {
  await c.query(`DROP SCHEMA IF EXISTS ${NAME} CASCADE; CREATE SCHEMA ${NAME}`);
  const tables: { name: string; copy: string; columns: string }[] = [];
  for (const [i, { name }] of (await c.query<{ name: string }>(TABLES)).rows.entries()) {
    const { rows } = await c.query<{ columns: string | null }>(`SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) AS columns FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''`, [name]);
    if (!rows[0]?.columns) continue;
    const copy = `${NAME}.t${i}`;
    await c.query(`CREATE TABLE ${copy} AS SELECT ${rows[0].columns} FROM ${name}`);
    tables.push({ name, copy, columns: rows[0].columns });
  }
  const { rows: names } = await c.query<{ name: string }>(`SELECT format('%I.%I', schemaname, sequencename) AS name FROM pg_sequences WHERE schemaname NOT IN ('mtool_audit', '${NAME}')`);
  const counters: { name: string; last_value: string; is_called: boolean }[] = [];
  for (const { name } of names) counters.push({ name, ...(await c.query(`SELECT last_value, is_called FROM ${name}`)).rows[0] });

  return () => connected(url, async (c) => {
    await c.query("BEGIN");
    try {
      // Foreign keys and the app's own triggers must not react to the restore.
      await c.query("SET LOCAL session_replication_role = replica; SET LOCAL lock_timeout = '10s'");
      const now = (await c.query<{ name: string }>(TABLES)).rows.map((r) => r.name);
      if (now.length) await c.query(`TRUNCATE ${now.join(", ")}`);
      for (const t of tables) if (now.includes(t.name)) await c.query(`INSERT INTO ${t.name} (${t.columns}) OVERRIDING SYSTEM VALUE SELECT ${t.columns} FROM ${t.copy}`);
      for (const s of counters) await c.query("SELECT setval($1::regclass, $2, $3)", [s.name, s.last_value, s.is_called]);
      await c.query("COMMIT");
    } catch (error) { await c.query("ROLLBACK").catch(() => {}); throw error; }
  });
});

/** Runs a schema or seed file. Commands for psql and for whole databases do not apply here. */
export const runSql = (url: string, text: string) => connected(url, async (c) => {
  const sql = text.replace(/^\uFEFF/, "").replace(/^\\.*$/gm, "").replace(/^\s*(CREATE|DROP)\s+DATABASE\b[^;]*;/gim, "");
  if (/^\s*COPY\s[\s\S]*?\sFROM\s+stdin/im.test(sql)) throw new Error("it contains COPY FROM stdin, which only psql can run. Export it with INSERT statements");
  if (sql.trim()) await c.query(sql);
});
