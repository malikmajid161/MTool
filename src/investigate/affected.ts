import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { Browser } from "playwright-core";
import type { Scalar } from "../../contracts/evidence.ts";
import type { AffectedGroup, AffectedRecords, Investigation, InvestigationEvent, Proposal } from "../../contracts/investigation.ts";
import { openBrowser } from "../capture.ts";
import { startEnvironment } from "../environment.ts";
import { RequestError } from "../errors.ts";
import type { Manifest } from "../manifest.ts";
import { PROJECT } from "../project.ts";
import { openReader } from "../toolbox/tools/database.ts";
import { runCase, type Inputs } from "./cases.ts";
import { applyChange, copyProject } from "./code.ts";
import { save, screenshotUrl } from "./investigate.ts";
import { casesOf } from "./verify.ts";

const MOST_GROUPS = 25, EXAMPLES = 10;
type Row = Record<string, Scalar>;
interface Sample { inputs: Inputs; row: Row }

/** The same value in a form and in a database: "true" and true, "2" and 2.00, "" and nothing. */
export function alike(a: unknown, b: unknown): boolean {
  const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const x = text(a), y = text(b);
  return x === y || (x !== "" && y !== "" && Number.isFinite(Number(x)) && Number(x) === Number(y));
}
const words = (t: string) => t.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Which column keeps which input. A column must agree in every run. A constant input also needs a similar name. */
export function mapInputs(samples: Sample[], ignore: string[]): Record<string, string> {
  const map: Record<string, string> = {}, columns = Object.keys(samples[0]!.row).filter((c) => !ignore.includes(c));
  for (const input of Object.keys(samples[0]!.inputs)) {
    const same = columns.filter((c) => samples.every((s) => alike(s.inputs[input], s.row[c])));
    const varied = new Set(samples.map((s) => String(s.inputs[input] ?? ""))).size > 1;
    const near = same.filter((c) => words(c).some((w) => words(input).some((v) => w === v || (Math.min(w.length, v.length) >= 3 && (w.startsWith(v) || v.startsWith(w))))));
    const found = near.length ? near : varied && same.length === 1 ? same : [];
    if (found.length === 1) map[input] = found[0]!;
  }
  return map;
}
const q = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (v: Scalar) => (v === null ? "IS NULL" : typeof v === "number" || typeof v === "boolean" ? `= ${v}` : `= '${String(v).replaceAll("'", "''")}'`);
const number = (v: Scalar) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

export async function connectionFor(given: unknown): Promise<string> {
  const own = typeof given === "string" && given.trim() ? given.trim() : (parseEnv(await readFile(join(PROJECT, ".env"), "utf8").catch(() => "")) as Record<string, string>).DATABASE_URL;
  if (!own) throw new RequestError(400, "no_connection", "Give the connection of the database, or write DATABASE_URL into the .env file of your project");
  if (!/^postgres(ql)?:\/\//i.test(own)) throw new RequestError(400, "no_connection", "The connection begins with postgres://");
  return own;
}

/** Repeats saved records with the old and the fixed code in a temporary copy, and compares both with what is saved. The real database is only read. */
export async function findAffected(inv: Investigation, p: Proposal, manifest: Manifest, connection: string, output: string, onEvent: (e: InvestigationEvent) => void = () => {}): Promise<void> {
  const say = (step: string) => onEvent({ type: "progress", step, at: new Date().toISOString() });
  const rule = manifest.stage_rules.find((r) => r.right.source === "database" && r.id === inv.rule_id) ?? manifest.stage_rules.find((r) => r.right.source === "database");
  const result: AffectedRecords = p.affected = { status: "running", table: "", key: "", column: "", counts: { total: 0, examined: 0, confirmed: 0, right: 0, insufficient: 0 }, difference: null, groups: [], query: "", summary: "Looking for harmed records", limits: [], error: null, finished_at: null };
  let browser: Browser | undefined, copy: Awaited<ReturnType<typeof copyProject>> | undefined, db: Awaited<ReturnType<typeof openReader>> | undefined;
  try {
    if (!rule) throw new Error("No rule compares a saved value, so there is nothing to look for in the database");
    await mkdir(join(output, inv.investigation_id), { recursive: true });
    browser = await openBrowser();
    copy = await copyProject(PROJECT, manifest.source);
    const file = join(copy.root, p.file), current = await readFile(file, "utf8"), isIn = p.applied?.status === "applied";
    // After an approved fix the project holds the new code, and the old one is taken from the change itself.
    const [oldCode, newCode] = isIn ? [await applyChange(PROJECT, manifest.source, { ...p, before: p.after, after: p.before }), current] : [current, await applyChange(PROJECT, manifest.source, p)];
    const link = manifest.link_field, readings = new Map<string, { row: Row | null }>();
    const repeat = async (code: string, all: Inputs[], name: string) => {
      await writeFile(file, code);
      const env = await startEnvironment(manifest, inv.build, copy!.root), rows: (Row | null)[] = [];
      try {
        for (const [i, inputs] of all.entries()) {
          say(`Repeating with the ${name} code: ${i + 1} of ${all.length}`);
          const { run, writes } = await runCase({ browser: browser!, env, manifest, folder: join(output, inv.investigation_id), url: screenshotUrl(inv.investigation_id) }, "affected", "working", inputs, true);
          const id = run.api.fields[link] ?? null, row: Row = {};
          // Later writes of the same row win, because they are what stays saved.
          for (const w of writes.filter((w) => !result.table || w.table === result.table)) Object.assign(row, w.after);
          rows.push(id === null || !Object.keys(row).length ? null : row);
          if (!result.table && writes.length) result.table = manifest.database.saved_in?.table ?? writes[0]!.table;
          if (!result.key && id !== null) result.key = manifest.database.saved_in?.key ?? Object.keys(row).find((c) => alike(row[c], id)) ?? "";
        }
      } finally { await env.stop(); }
      return rows;
    };

    // First learn from known cases which column keeps which input.
    const known = casesOf(inv, manifest).map((c) => c.inputs).slice(0, 6);
    const probes: Inputs[] = Object.entries(known[0]!).filter(([, v]) => typeof v === "string" && v !== "" && !/^(true|false)$/.test(v) && !Number.isFinite(Number(v))).map(([k, v]) => ({ ...known[0]!, [k]: `${v}x` }));
    const learned = await repeat(oldCode, [...known, ...probes], "old");
    const samples = known.flatMap((inputs, i) => (learned[i] ? [{ inputs, row: learned[i]! }] : []));
    if (!samples.length || !result.key) throw new Error("The test runs saved no record that could be recognised");
    result.column = manifest.database.saved_in?.columns[rule.right.field] ?? (Object.keys(samples[0]!.row).find((c) => c === rule.right.field) ?? Object.keys(samples[0]!.row).find((c) => words(rule.right.field).includes(c)) ?? "");
    if (!result.column) throw new Error(`The column that keeps ${rule.right.field} was not recognised`);
    const map = mapInputs(samples, [result.key, result.column]);
    // A text such as a name changes nothing. It is left out, so that no personal data is read.
    const free = Object.keys(known[0]!).filter((k) => { const i = probes.findIndex((x) => x[k] !== known[0]![k]); return i >= 0 && !!learned[known.length + i] && alike(learned[known.length + i]![result.column], learned[0]?.[result.column]); });
    const relevant = Object.keys(known[0]!).filter((k) => !free.includes(k)), lost = relevant.filter((k) => !map[k]);
    const missingTrigger = lost.filter((k) => inv.trigger?.kept.includes(k));
    if (missingTrigger.length) throw new Error(`The table ${result.table} does not keep ${missingTrigger.join(" and ")}. Without it nobody can tell which records were harmed`);
    if (lost.length) result.limits.push(`The table does not keep ${lost.join(", ")}. Mtool used the tested value for it`);
    const fixed = Object.keys(samples[0]!.row).filter((c) => /(_id|Id)$/.test(c) && c !== result.key && !Object.values(map).includes(c) && samples.every((s) => alike(s.row[c], samples[0]!.row[c]) && s.row[c] !== null));

    say("Reading the saved records");
    db = await openReader(connection, null);
    const present = new Set((await db.ask("SELECT column_name AS c FROM information_schema.columns WHERE table_name = $1", [result.table])).map((r) => String(r.c)));
    const inputs = relevant.filter((k) => map[k]), columns = [...new Set([...inputs.map((k) => map[k]!), ...fixed])];
    const absent = [...columns, result.key, result.column].filter((c) => !present.has(c));
    if (!present.size) throw new Error(`The database has no table ${result.table}`);
    if (absent.length) throw new Error(`The table ${result.table} has no column ${absent.join(", ")} there`);
    const total = (await db.ask(`SELECT count(*)::int AS n FROM ${q(result.table)}`))[0]!.n as number;
    const list = [...columns.map(q), q(result.column)].join(", ");
    const rows = await db.ask(`SELECT ${list}, count(*)::int AS mtool_n, (array_agg(${q(result.key)}::text ORDER BY ${q(result.key)}))[1:${EXAMPLES}] AS mtool_keys FROM ${q(result.table)} GROUP BY ${columns.map((_, i) => i + 1).concat(columns.length + 1).join(", ")} ORDER BY mtool_n DESC LIMIT 2000`);
    const inputsOf = (row: Record<string, unknown>): Inputs => ({ ...known[0]!, ...Object.fromEntries(inputs.map((k) => { const v = row[map[k]!], like = known[0]![k]; return [k, v === null || v === undefined ? "" : typeof like === "number" ? Number(v) : String(v)]; })) });
    const triggers = (i: Inputs) => (inv.trigger ? inv.trigger.kept.filter((k) => alike(i[k], inv.trigger!.inputs[k])).length : 0);
    const combinations = [...new Map(rows.map((r) => [JSON.stringify(inputsOf(r)), inputsOf(r)])).entries()].sort(([, a], [, b]) => triggers(b) - triggers(a)).slice(0, MOST_GROUPS);
    const all = combinations.map(([, i]) => i);
    const before = all.length ? await repeat(oldCode, all, "old") : [], after = all.length ? await repeat(newCode, all, "fixed") : [];
    combinations.forEach(([key], i) => { readings.set(`o${key}`, { row: before[i] ?? null }); readings.set(`n${key}`, { row: after[i] ?? null }); });

    let difference: number | null = 0, examined = 0;
    for (const r of rows) {
      const key = JSON.stringify(inputsOf(r)), saved = r[result.column] as Scalar, records = r.mtool_n as number, old = readings.get(`o${key}`), fix = readings.get(`n${key}`);
      const other = fixed.find((c) => !alike(r[c], samples[0]!.row[c])), old_code = old?.row?.[result.column] ?? null, fixed_code = fix?.row?.[result.column] ?? null;
      const [kind, reason]: [AffectedGroup["result"], string] = other ? ["insufficient", `${other} is ${r[other]}. Only ${samples[0]!.row[other]} was tested`]
        : !old ? ["insufficient", `Only the first ${MOST_GROUPS} combinations were repeated`]
        : old_code === null || fixed_code === null ? ["insufficient", "The app did not accept these values in the test"]
        : alike(saved, fixed_code) ? ["right", "The fixed code gives the saved value"]
        : alike(saved, old_code) ? ["confirmed", `The old code gives exactly ${saved}. The fixed code gives ${fixed_code}`]
        : ["insufficient", "Neither version gives the saved value. A price or a rule may have been different then, or somebody changed the record"];
      result.counts[kind] += records; examined += records;
      if (kind === "confirmed") { const a = number(fixed_code), b = number(saved); difference = difference === null || a === null || b === null ? null : difference + (a - b) * records; }
      result.groups.push({ result: kind, values: Object.fromEntries(columns.map((c) => [c, r[c] as Scalar])), records, saved, old_code, fixed_code, examples: (r.mtool_keys as string[]) ?? [], reason });
    }
    const rank = { confirmed: 0, insufficient: 1, right: 2 };
    result.groups.sort((a, b) => rank[a.result] - rank[b.result] || b.records - a.records);
    const harmed = result.groups.filter((g) => g.result === "confirmed");
    Object.assign(result.counts, { total, examined });
    result.groups = result.groups.slice(0, 200);
    result.difference = harmed.length && difference !== null ? Number(difference.toFixed(2)) : null;
    result.query = harmed.length ? `SELECT * FROM ${q(result.table)}\nWHERE ${harmed.slice(0, 50).map((g) => `(${[...Object.entries(g.values), [result.column, g.saved] as [string, Scalar]].map(([c, v]) => `${q(c)} ${literal(v)}`).join(" AND ")})`).join("\n   OR ")};` : "";
    result.limits.push("The records were repeated with the prices and rules of the test data. If those were different when a record was made, it appears as insufficient", "Mtool changed nothing in this database. Decide with the people responsible how to correct the records");
    if (examined < total) result.limits.push(`${total - examined} records with rare combinations were not examined`);
    Object.assign(result, { status: "finished", summary: `${result.counts.confirmed} of ${total} saved records are confirmed as harmed, ${result.counts.right} are right, ${total - result.counts.confirmed - result.counts.right} cannot be decided` });
  } catch (e) { Object.assign(result, { status: "error", summary: "The harmed records could not be determined", error: (e as Error).message }); }
  await db?.close().catch(() => {}); await browser?.close().catch(() => {}); await copy?.remove().catch(() => {});
  result.finished_at = new Date().toISOString();
  await save(inv, output);
  onEvent({ type: "done", step: result.summary, at: result.finished_at });
}
