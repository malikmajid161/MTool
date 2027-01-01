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
  assert.deepEqual((await (async () => { const { mkdtemp, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path"); const r = await mkdtemp(join(tmpdir(), "mtool-sec-")); try { return await security(r, files); } finally { await rm(r, { recursive: true, force: true }); } })()).problems.filter((p) => /secret/i.test(p.title)), []);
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

test("lint() runs Oxlint when it is installed and ESLint is not, and still skips cleanly when neither is there", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const { lint } = await import("../src/health/tools.ts");
  const root = await mkdtemp(join(tmpdir(), "mtool-oxlint-"));
  try {
    const pkg = { name: "a", scripts: { lint: "oxlint ." }, dependencies: {} };
    await writeFile(join(root, "package.json"), JSON.stringify(pkg));
    await writeFile(join(root, ".oxlintrc.json"), "{}");
    await mkdir(join(root, "node_modules/oxlint/bin"), { recursive: true });
    const fake = join(root, "node_modules/oxlint/bin/oxlint"), say = (text: string) => writeFile(fake, `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(text)});\n`);
    // The answer as Oxlint 1 writes it, copied from a real run.
    const answer = (list: object[]) => JSON.stringify({ diagnostics: list, number_of_files: 1, number_of_rules: 90 }, null, 1);
    const real = { message: "`debugger` statement is not allowed", code: "eslint(no-debugger)", severity: "error", help: "Remove the debugger statement", filename: "a.js", labels: [{ span: { offset: 24, length: 8, line: 2, column: 14 } }] };
    const run = () => lint(root, [{ folder: root, name: "", pkg } as never], [{ file: "a.js", text: "a\nb", lines: ["a", "b"] }]);
    await say(answer([real, { ...real, filename: "node_modules/x/a.js" }]));
    const r1 = await run();
    assert.equal(r1.problems.length, 1); assert.equal(r1.problems[0]!.area, "lint"); assert.equal(r1.problems[0]!.severity, "problem");
    assert.equal(r1.problems[0]!.place?.line, 2); assert.match(r1.problems[0]!.evidence.join(" "), /no-debugger/); assert.equal(r1.result.status, "problems");
    await say(answer([]));
    assert.equal((await run()).result.status, "good");
    // A crash or an unknown answer is not a clean result.
    for (const broken of ["", "thread 'main' panicked", "{ \"other\": 1 }"]) { await say(broken); const r = await run(); assert.equal(r.result.status, "problems"); assert.match(r.problems[0]!.title, /could not finish/); }
    // Nothing installed: skip, no false "good".
    const bare = await mkdtemp(join(tmpdir(), "mtool-oxlint-bare-"));
    await writeFile(join(bare, "package.json"), JSON.stringify({ name: "b", scripts: {}, dependencies: {} }));
    const r2 = await lint(bare, [{ folder: bare, name: "", pkg: { name: "b", scripts: {}, dependencies: {} } } as never], []);
    assert.equal(r2.problems.length, 0); assert.equal(r2.result.status, "not_checked"); assert.ok(/no ESLint or Oxlint/.test(r2.result.message));
    await rm(bare, { recursive: true, force: true });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("codeFix removes .only/.skip markers without touching anything else", async () => {
  const { codeFix } = await import("../src/agent/code-repair.ts");
  const file = "x.test.ts", text = [
    'import { it, test, describe } from "node:test";',
    'describe.only("unit", () => {',
    '  it.only("adds", () => {});',
    '  it.skip("this one later", () => {});',
    '  test("this one runs", () => {});',
    '});',
  ].join("\n") + "\n";
  const out = codeFix("A test is switched off", file, [{ file, text, lines: text.split("\n") }]);
  assert.ok(!("reason" in out), `expected a fix, got: ${"reason" in out ? out.reason : ""}`);
  assert.equal(out.changed.includes(".only("), false); assert.equal(out.changed.includes(".skip("), false);
  assert.ok(out.changed.includes('describe("unit"')); assert.ok(out.changed.includes('it("adds"'));
  assert.ok(out.changed.includes('it("this one later"')); assert.ok(out.changed.includes('test("this one runs"'));
  // Diff mentions both removals
  assert.ok(out.diff.includes("-") && out.diff.includes("+"));
});
