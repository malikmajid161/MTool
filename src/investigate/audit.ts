import pg from "pg";
import type { Scalar } from "../../contracts/evidence.ts";

export interface RawWrite {
  at: string; operation: "INSERT" | "UPDATE" | "DELETE"; table: string; transaction_id: string; application: string; statement: string;
  before: Record<string, Scalar> | null; after: Record<string, Scalar> | null;
}

/** Records every row change. Used only inside the disposable database that Mtool created. */
const INSTALL = `
DROP SCHEMA IF EXISTS mtool_audit CASCADE;
CREATE SCHEMA mtool_audit;
CREATE TABLE mtool_audit.writes (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT clock_timestamp(), operation text NOT NULL, table_name text NOT NULL,
  transaction_id text NOT NULL, application text NOT NULL, statement text NOT NULL, before jsonb, after jsonb
);
CREATE FUNCTION mtool_audit.record() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $fn$
BEGIN
  INSERT INTO mtool_audit.writes (operation, table_name, transaction_id, application, statement, before, after)
  VALUES (TG_OP, TG_TABLE_NAME, txid_current()::text, coalesce(nullif(current_setting('application_name', true), ''), 'app'), left(current_query(), 10000),
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END, CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN NULL;
END $fn$;
DO $do$ DECLARE t record; BEGIN
  FOR t IN SELECT schemaname, tablename FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'mtool_audit', 'mtool_snapshot') LOOP
    EXECUTE format('CREATE TRIGGER mtool_record AFTER INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION mtool_audit.record()', t.schemaname, t.tablename);
  END LOOP;
END $do$;`;

async function withClient<T>(url: string, work: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url, application_name: "mtool" });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}

export const installAudit = (url: string) => withClient(url, async (c) => void (await c.query(INSTALL)));

export interface SavedIn { table: string; key: string }

/**
 * Writes to rows that carry this ID, oldest first. A small number such as 3 is also a quantity or another row's ID,
 * so a known table counts only by its key, and other tables only by a column with the name of the link, such as order_id.
 */
export const readWrites = (url: string, id: Scalar, link?: string, home?: SavedIn): Promise<RawWrite[]> => withClient(url, async (c) => {
  const { rows } = await c.query(
    `SELECT at, operation, table_name AS "table", transaction_id, application, statement, before, after FROM mtool_audit.writes w
     WHERE EXISTS (SELECT 1 FROM jsonb_each_text(coalesce(w.after, w.before)) e WHERE e.value = $1
       AND ($2::text IS NULL OR (w.table_name = $2 AND e.key = $3) OR (w.table_name <> $2 AND lower(replace(e.key, '_', '')) = lower(replace($4, '_', ''))))) ORDER BY w.id`,
    [String(id), home?.table ?? null, home?.key ?? null, link ?? null]);
  return rows.map((r) => ({ ...r, at: (r.at as Date).toISOString() }) as RawWrite);
});
