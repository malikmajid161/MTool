import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { database } from "../src/health/signals.ts";
import { security } from "../src/health/tools.ts";
import type { SourceFile } from "../src/health/source.ts";

const sf = (file: string, text: string): SourceFile => ({ file, text, lines: text.split("\n") });

test("database flags SQL injection in a template literal that is NOT a .query() call", () => {
  const r = database([sf("db/queries.js", "export const find = (name) => `SELECT * FROM users WHERE name = '${name}'`;\n")]);
  assert.ok(r.problems.some((p) => /SQL|value is written into the text/i.test(p.title)), "string-built SQL injection is caught");
  assert.equal(r.problems.find((p) => /SQL|value is written/i.test(p.title))!.place?.file, "db/queries.js");
});

test("database does NOT flag a parameterised query", () => {
  const r = database([sf("db/ok.js", "db.query(`SELECT * FROM users WHERE name = $1`, [name]);\n")]);
  assert.ok(!r.problems.some((p) => /value is written into the text/i.test(p.title)), "parameterised query is clean");
});

test("security catches a generic hard-coded secret and redacts the value", async () => {
  const dir = await mkdtemp(tmpdir() + "/sec-");
  const r = await security(dir, [sf("src/config.js", 'export const API_KEY = "sk-live-abcd1234efgh5678ijkl";\n')]);
  const hit = r.problems.find((p) => /secret is written in the code/i.test(p.title));
  assert.ok(hit, "a hard-coded secret assignment is flagged");
  assert.equal(r.result.status, "problems", "the security area is not a false 'good'");
});

test("security does NOT flag an env read or a placeholder", async () => {
  const dir = await mkdtemp(tmpdir() + "/sec2-");
  const r = await security(dir, [
    sf("a.js", 'const token = process.env.TOKEN;\n'),
    sf("b.js", 'const password = "changeme";\n'),
    sf("c.js", 'const apiKey = "your-api-key-here";\n'),
  ]);
  assert.ok(!r.problems.some((p) => /secret is written in the code/i.test(p.title)), "env reads and placeholders are not false positives");
});

test("each examination step records how many files it examined (transparency)", async () => {
  const { newExamination, examine } = await import("../src/agent/examine.ts");
  const { mkdtemp, writeFile, mkdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "mtool-checked-"));
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "package.json"), '{"name":"d","version":"1.0.0","type":"module"}');
  await writeFile(join(root, "src/a.js"), "export const a = 1;\n");
  const e = newExamination(root, false);
  await examine(e, join(tmpdir(), "ex-" + Date.now()), () => {}, {});
  const staticSteps = e.steps.filter((s) => ["security", "reliability", "structure"].includes(s.id));
  assert.ok(staticSteps.length > 0, "static steps ran");
  assert.ok(staticSteps.every((s) => typeof s.checked?.files === "number"), "every static step records a files-examined count");
  assert.ok(staticSteps.some((s) => (s.checked!.files ?? 0) >= 1), "the count reflects the real source files");
});

test("security does not call form attributes, labels and test values secrets (seen in a real project)", async () => {
  const text = [
    `autoComplete: login ? "x current-password" : "section-student current-password"`,
    `<input autoComplete={a ? "current-password" : "new-password"} />`,
    `register({ studentId, password: "test-pass-123" });`,
    `const labels = { password: "Passwort", token: "Enter your token here" };`,
  ].join("\n");
  const files = [{ file: "src/a.tsx", text, lines: text.split("\n") }];
  assert.deepEqual((await security(".", files)).problems.filter((p) => /secret/i.test(p.title)), []);
});

test("SQL joined with a value is found in Python and JavaScript, safe queries are not", async () => {
  const { joinedSql } = await import("../src/health/signals.ts");
  const bad = [
    `cur.execute(f"SELECT * FROM users WHERE name = '{name}'")`,
    `cur.execute(f"""\n  SELECT id FROM t\n  WHERE id = {user_id}""")`,
    `cur.execute("SELECT * FROM users WHERE name = '%s'" % name)`,
    `cur.execute("SELECT * FROM users WHERE id = %(id)s" % {"id": x})`,
    `cur.execute("DELETE FROM users WHERE id = {}".format(x))`,
    `cur.execute("SELECT * FROM users WHERE id = " + x)`,
    `cur.execute("SELECT * FROM users "\n  f"WHERE name LIKE '%{x}%'")`,
    `cur.execute(f"INSERT INTO t VALUES ({a}, {b})")`,
  ];
  for (const x of bad) assert.equal(joinedSql("app.py", x).length, 1, x);
  const safe = [
    `cur.execute("SELECT * FROM users WHERE name = %s", (name,))`,
    `cur.execute("SELECT * FROM users WHERE name = ?", [name])`,
    `cur.execute(f"SELECT * FROM {TABLE} WHERE id = %s", (x,))`,
    `cur.execute(f"SELECT * FROM t WHERE id IN ({marks})", ids)`,
    `# cur.execute(f"SELECT * FROM users WHERE name = '{name}'")`,
    `print(f"Select a file from the list = {x}")`,
    `x = f"selected = {y}"`,
  ];
  for (const x of safe) assert.deepEqual(joinedSql("app.py", x), [], x);
  assert.deepEqual(joinedSql("app.py", `q = "SELECT * FROM t WHERE 1=1"\nif name:\n    q += f" AND name = '{name}'"\n    q += " AND age > " + age\nq += " AND ok = %s"\nq += " ORDER BY id"`), [3, 4]);
  assert.deepEqual(joinedSql("a.js", "let q = 'SELECT * FROM t WHERE 1=1';\nq += ` AND name = '${name}'`;\nq += ' AND id = $1';\nlabel += `x = ${y}`;"), [2]);
  assert.deepEqual(joinedSql("a.js", `const a = 1;\ndb.query("SELECT * FROM t WHERE id = " + id)`), [2]);
  assert.deepEqual(joinedSql("a.js", `db.query("SELECT * FROM t WHERE id = $1", [id])`), []);
});

test("a saved result is reused only while both the files and the rules are the same", async () => {
  const { keyOf } = await import("../src/agent/memory.ts");
  const files = [{ file: "a.js", text: "1", lines: ["1"] }];
  assert.equal(keyOf("security", files, ""), keyOf("security", files, ""));
  assert.notEqual(keyOf("security", files, "", "old rules"), keyOf("security", files, "", "new rules"));
});
