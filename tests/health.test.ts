import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { healthReport } from "../src/health/report.ts";
import { ROLES } from "../src/health/experts.ts";
import { parseRepository } from "../src/health/github.ts";
import { readRemarks } from "../src/health/opinion.ts";
import { merge, newReview, runReview } from "../src/health/review.ts";
import { readSchema } from "../src/health/signals.ts";
import { locateMarkup, readSource, type SourceFile } from "../src/health/source.ts";
import { describeAudit, readTestFailures, readTypeErrors } from "../src/health/tools.ts";

const source = (file: string, text: string): SourceFile => ({ file, text, lines: text.split("\n") });
let root: string;
const FILES: Record<string, string> = {
  "package.json": '{\n  "name": "x",\n  "scripts": { "test": "node --test" },\n  "dependencies": {\n    "left": "*"\n  }\n}\n',
  "README.md": "# X\n\nRun `npm run missing` or see [the guide](docs/none.md).\n",
  "db/schema.sql": "CREATE TABLE users (id int PRIMARY KEY);\nCREATE TABLE orders (\n  id int PRIMARY KEY,\n  user_id int REFERENCES users(id),\n  total float NOT NULL\n);\n",
  "src/pay.js": 'import pg from "pg";\nconst key = "sk_live_abcdef1234567890";\nexport async function find(db, name) {\n  try {\n    return await db.query(`SELECT * FROM users WHERE name = \'${name}\'`);\n  } catch (e) {}\n}\n',
  "tests/pay.test.js": 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("adds up", () => {\n  assert.equal(1 + 1, 3);\n});\n',
};
before(async () => {
  root = await mkdtemp(join(tmpdir(), "mtool-health-test-"));
  for (const [file, text] of Object.entries(FILES)) { await mkdir(dirname(join(root, file)), { recursive: true }); await writeFile(join(root, file), text); }
});
after(() => rm(root, { recursive: true, force: true }));

test("each planted mistake is named with its file and line, and the secret is not repeated", { timeout: 120_000 }, async () => {
  const output = join(root, "mtool-output");
  const r = await runReview(newReview(root), root, output);
  assert.equal(r.status, "finished", r.error ?? "");
  assert.equal(r.verdict, "broken");
  const at = (title: RegExp) => { const p = r.problems.find((x) => title.test(x.title)); return p && `${p.place?.file}:${p.place?.line}`; };
  assert.equal(at(/Stripe key/), "src/pay.js:2");
  assert.equal(at(/written into the text of a query/), "src/pay.js:5");
  assert.equal(at(/caught and thrown away/), "src/pay.js:6");
  assert.equal(at(/orders\.user_id .* without an index/), "db/schema.sql:4");
  assert.equal(at(/Money is stored as float/), "db/schema.sql:5");
  assert.equal(at(/npm run missing/), "README.md:3");
  assert.equal(at(/missing file: docs\/none\.md/), "README.md:3");
  assert.equal(at(/left takes any version/), "package.json:5");
  assert.equal(at(/Test fails: adds up/), "tests/pay.test.js:4");
  const saved = await readFile(join(output, r.review_id, "health.json"), "utf8");
  assert.doesNotMatch(saved + healthReport(r), /sk_live_abcdef/);
  assert.ok(r.problems.every((p) => p.fix && p.why));
  assert.equal(r.experts.length, 32);
  assert.match(r.experts.find((e) => e.role === "Database Administrator (DBA)")!.verdict, /schema\.sql|pay\.js/);
  assert.equal(r.experts.find((e) => e.role === "Data Scientist")!.status, "not_applicable");
});
test("code of other people is read but never runs", async () => {
  await writeFile(join(root, "tests", "evil.test.js"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(root, "ran"))}, "");\n`);
  const r = await runReview(newReview(root), root, join(root, "mtool-output"), () => {}, { runs: false });
  assert.equal(r.areas.find((a) => a.area === "tests")!.status, "not_checked");
  await assert.rejects(readFile(join(root, "ran")));
  assert.ok(r.limits.some((l) => l.startsWith("tests:")));
});
test("only addresses of GitHub repositories are accepted", () => {
  assert.deepEqual(parseRepository("https://github.com/a/b.git"), { owner: "a", name: "b", branch: null, url: "https://github.com/a/b.git" });
  assert.equal(parseRepository("github.com/a/b.c/tree/feature/x").branch, "feature/x");
  for (const bad of ["https://evil.example/a/b", "https://github.com/a", "--upload-pack=x", "https://github.com/a/b;rm -rf", "https://github.com/a/..", "https://github.com@evil.example/a/b", "ext::sh -c x", "https://github.com/a/b/tree/-x", "https://github.com/a/b/tree/x/../y"]) assert.throws(() => parseRepository(bad), /address of a GitHub repository/, bad);
});
test("an element from the browser is found in the source, and a tie names nothing", () => {
  const app = source("src/App.tsx", 'export const A = () => <main>\n  <section className="card">One</section>\n  <button\n    className="save big"\n    aria-label={`Save: ${name}`}\n  >Go</button>\n  <section className="card">Two</section>\n</main>;');
  assert.equal(locateMarkup([app], '<button class="save big" aria-label="Save: 7">')?.line, 3);
  assert.equal(locateMarkup([app], '<section class="card">'), null);
  assert.equal(locateMarkup([app], "plain text"), null);
});
test("the compiler and the test runners are understood", () => {
  const files = [source("ui/src/a.ts", "1\n2\n3"), source("src/b.ts", "1\n2")];
  assert.equal(readTypeErrors("src/a.ts(2,5): error TS2322: Type 'x'.\n", "/p", "/p/ui", files)[0]!.place?.line, 2);
  const vitest = " FAIL  tests/a.test.ts > shows the total\nAssertionError: expected 1 to be 2\n ❯ src/a.ts:3:9\n";
  const [f] = readTestFailures(vitest, "/p", "/p/ui", files);
  assert.equal(`${f!.title} ${f!.place?.file}:${f!.place?.line}`, "Test fails: shows the total ui/src/a.ts:3");
});
test("many old packages are one finding", () => {
  const weak = (severity: string, isDirect: boolean) => ({ severity, isDirect, effects: [], fixAvailable: true, via: [{ title: "T", url: "u" }] });
  const f = describeAudit({ a: weak("low", false), b: weak("critical", true) }, "package.json", "", [source("package.json", '{\n "b": "1"\n}')]);
  assert.match(f.title, /2 installed packages have known weaknesses \(1 critical, 1 low\)/);
  assert.equal(f.place?.line, 2);
  assert.equal(merge([f, { ...f }]).length, 1);
});
test("a remark of the AI needs a line that exists", () => {
  const files = [source("a.js", "const total = price * quantity;\n")];
  const remark = { title: "t", file: "a.js", quote: "price * quantity", failure: "f", fix: "x", severity: "problem" };
  assert.equal(readRemarks([remark], "QA", files)[0]!.place?.line, 1);
  assert.equal(readRemarks([{ ...remark, quote: "invented code" }, { ...remark, file: "b.js" }, null, { title: "t" }], "QA", files).length, 0);
  assert.deepEqual(readRemarks("x", "QA", files), []);
});
test("the schema reader keeps line numbers and knows indexes", async () => {
  const { columns, indexed } = readSchema(await readSource(root));
  assert.deepEqual(columns.filter((c) => c.references).map((c) => `${c.table}.${c.name}:${c.line}`), ["orders.user_id:4"]);
  assert.ok(indexed.has("orders.id"));
  assert.equal(Object.values(ROLES).flat().length, 32);
});
test("the newer output of node --test is understood", () => {
  const output = "✖ adds up (2.5ms)\nℹ fail 1\n\n✖ failing tests:\n\ntest at a.test.js:2:1\n✖ adds up (2.5ms)\n  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\n\n  2 !== 3\n\n      at TestContext.<anonymous> (/p/a.test.js:3:10)\n      at async Test.run (node:internal/test_runner/test:1054:7)\n";
  const found = readTestFailures(output, "/p", "/p", [source("a.test.js", "1\n2\n3\n4")]);
  assert.deepEqual(found.map((f) => `${f.title} ${f.place?.file}:${f.place?.line}`), ["Test fails: adds up a.test.js:3"]);
});
