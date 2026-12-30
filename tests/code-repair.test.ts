import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { codeFix } from "../src/agent/code-repair.ts";
import { examine, newExamination } from "../src/agent/examine.ts";
import { applyRepair, undoRepair } from "../src/agent/fix.ts";

const CATCH = "An error is caught and thrown away", TIME = "A call to another service has no time limit", POOL = "A lost database connection can stop the whole app", SQL = "A value is written into the text of a query";
const files = (list: Record<string, string>) => Object.entries(list).map(([file, text]) => ({ file, text, lines: text.split("\n") }));
const fix = (title: string, text: string, more: Record<string, string> = {}, file = "a.js") => codeFix(title, file, files({ [file]: text, ...more }));
const changed = (...a: Parameters<typeof fix>) => { const r = fix(...a); return "reason" in r ? assert.fail(r.reason) : r.changed; };
const refused = (...a: Parameters<typeof fix>) => { const r = fix(...a); return "reason" in r ? r.reason : assert.fail(r.changed); };

test("an ignored error is printed, and text that only looks like code stays", () => {
  assert.equal(changed(CATCH, 'try { a() } catch {}\nconst s = "catch (e) {}"; // catch {}\n'), 'try { a() } catch (error) { console.error(error); }\nconst s = "catch (e) {}"; // catch {}\n');
  assert.equal(changed(CATCH, "try { a() } catch (err) {\n}\ntry { b() } catch { /* on purpose */ }\n"), "try { a() } catch (err) { console.error(err); }\ntry { b() } catch { /* on purpose */ }\n");
  assert.equal(changed(CATCH, "const x: number = 1;\ntry { f<string>() } catch (e: unknown) {}", {}, "a.ts"), "const x: number = 1;\ntry { f<string>() } catch (e: unknown) { console.error(e); }");
  assert.match(refused(CATCH, "try { a() } catch ({ code }) {}"), /cannot name it/);
  assert.match(refused(CATCH, "try { a( } catch {}"), /could not be parsed/);
  assert.match(refused(CATCH, "try:\n  a()\nexcept: pass", {}, "a.py"), /by hand/);
});

test("a time limit is added only where the options are visible", () => {
  assert.equal(changed(TIME, 'fetch("https://x.io"); fetch("/own")'), 'fetch("https://x.io", { signal: AbortSignal.timeout(10_000) }); fetch("/own")');
  assert.equal(changed(TIME, 'fetch(`https://x.io/${id}`, { method: "POST" })'), 'fetch(`https://x.io/${id}`, { signal: AbortSignal.timeout(10_000), method: "POST" })');
  assert.match(refused(TIME, 'fetch("https://x.io", options)'), /elsewhere/);
  assert.match(refused(TIME, 'fetch("https://x.io", { ...options })'), /spread/);
});

test("a pool gets a listener only where its name is certain", () => {
  assert.equal(changed(POOL, 'const pool = new Pool();\nmodule.exports = pool;'), 'const pool = new Pool();\npool.on("error", (error) => console.error(error));\nmodule.exports = pool;');
  assert.match(refused(POOL, "module.exports = { pool: new Pool() }"), /not a constant/);
});

const PG = { "package.json": '{"dependencies":{"pg":"8"}}', "b.js": 'db.query("SELECT 1 WHERE 1 = $1", [1])' };
test("a value becomes a parameter only in a place where a value can stand", () => {
  assert.equal(changed(SQL, `db.query("SELECT * FROM t WHERE name = '" + name + "' AND age > " + age)`, PG), 'db.query("SELECT * FROM t WHERE name = $1 AND age > $2", [name, age])');
  assert.equal(changed(SQL, "db.query(`INSERT INTO t (a, b) VALUES ('${req.query.a}', ${b}) RETURNING id`)", PG), 'db.query("INSERT INTO t (a, b) VALUES ($1, $2) RETURNING id", [req.query.a, b])');
  assert.equal(changed(SQL, "db.query(`SELECT * FROM t WHERE id = ${id}`)", { ...PG, "package.json": '{"dependencies":{"mysql2":"3"}}' }), 'db.query("SELECT * FROM t WHERE id = ?", [id])');
  assert.match(refused(SQL, "db.query(`SELECT * FROM ${table} WHERE id = ${id}`)", PG), /name of a table/);
  assert.match(refused(SQL, "db.query(`SELECT * FROM t WHERE a = 1 ${where}`)", PG), /name of a table/);
  assert.match(refused(SQL, "db.query(`SELECT * FROM t WHERE a LIKE '%${q}%'`)", PG), /inside quotes/);
  assert.match(refused(SQL, "db.query(`SELECT * FROM t WHERE a = ${b} + 1`, [c])", PG), /already has parameters/);
  assert.match(refused(SQL, "db.query(`SELECT * FROM t WHERE a = ${b}`)", { "package.json": '{"dependencies":{"pg":"8"}}' }), /cannot tell whether it accepts/);
  assert.match(refused(SQL, "db.query(`SELECT * FROM t WHERE a = ${b}`)", { ...PG, "package.json": "{}" }), /which database driver/);
});

test("windows line endings and far apart changes keep the rest of the file, and the diff shows both", () => {
  const text = `try { a() } catch {}\r\n${"x;\r\n".repeat(20)}try { b() } catch {}\r\n`, r = fix(CATCH, text);
  assert.ok("diff" in r);
  assert.equal(r.changed, text.replaceAll("catch {}", "catch (error) { console.error(error); }"));
  assert.equal(r.diff.match(/^@@/gm)?.length, 2);
  assert.equal(r.diff.match(/^\+[^+]/gm)?.length, 2);
});

test("a suggestion is proven in a copy, applied after approval, checked again, and can be undone", { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-code-")), out = join(dir, "_out");
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "src"));
  const one = "export const q = (db, name) => db.query(\"SELECT * FROM t WHERE name = '\" + name + \"'\");\n", two = "export const p = (db, id) => db.query(\"SELECT * FROM t WHERE id = $1\", [id]);\nexport const r = (db, name) => db.query(\"SELECT * FROM t WHERE name = '\" + name + \"'\");\n";
  await writeFile(join(dir, "package.json"), '{"name":"shop","type":"module","dependencies":{"pg":"8"}}');
  await writeFile(join(dir, "src", "one.js"), one);
  await writeFile(join(dir, "src", "two.js"), two);
  const e = await examine(newExamination(dir, false), out, () => {}, { memory: join(dir, "m.json") });
  const p = e.problems.find((x) => x.title === SQL)!;
  assert.ok(p.repair, JSON.stringify(p.preview));
  assert.match(p.repair.diff, /^\+.*\$1.*\[name\]/m);
  assert.match(p.repair.retest, /tests did not run/);
  assert.equal(await readFile(join(dir, "src", "one.js"), "utf8"), one, "nothing changes before the approval");
  await assert.rejects(() => applyRepair(e, p.id, "other", out));
  const done = await applyRepair(e, p.id, p.repair.plan_id, out);
  assert.equal(done.status, "applied", done.message);
  assert.match(done.message, /gone from this file\. 1 more file has the same problem/);
  assert.match(await readFile(join(dir, "src", "one.js"), "utf8"), /\$1", \[name\]/);
  assert.equal((await undoRepair(e, p.id, out)).status, "undone");
  assert.equal(await readFile(join(dir, "src", "one.js"), "utf8"), one);
});

test("a finding that needs a person says why and gets no fix", { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-code-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "a.js"), "export const q = (db, t) => db.query(`SELECT * FROM ${t} WHERE id = ${t}`);\n");
  const e = await examine(newExamination(dir, false), join(dir, "_out"), () => {}, { memory: join(dir, "m.json") });
  const p = e.problems.find((x) => x.title === SQL)!;
  assert.equal(p.repair, undefined);
  assert.ok(p.preview?.status === "unavailable" && p.preview.reason.length > 20);
});

test("when the first file needs a person, a provable change in another file is still offered", { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-code-")), out = join(dir, "_out");
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "package.json"), '{"name":"shop","type":"module","dependencies":{"pg":"8"}}');
  await writeFile(join(dir, "a.js"), "export const q = (db, table, id) => db.query(`SELECT * FROM ${table} WHERE id = ${id}`);\n");
  await writeFile(join(dir, "b.js"), "export const p = (db, id) => db.query(\"SELECT 1 WHERE 1 = $1\", [id]);\nexport const r = (db, id) => db.query(`SELECT * FROM t WHERE id = ${id}`);\n");
  const e = await examine(newExamination(dir, false), out, () => {}, { memory: join(dir, "m.json") }), p = e.problems.find((x) => x.title === SQL)!;
  assert.equal(p.place?.file, "a.js");
  assert.match(p.repair?.diff ?? "", /^\+\+\+ b\/b\.js$/m);
  assert.match(p.repair!.retest, /^This changes b\.js\. a\.js needs a person: /);
  assert.match((await applyRepair(e, p.id, p.repair!.plan_id, out)).message, /1 more file has the same problem/);
});
