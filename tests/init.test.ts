import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { firstNumber, readApi } from "../src/capture.ts";
import { databaseVariable, detect, direct, fixedDatabase } from "../src/init/detect.ts";
import { derive, similar } from "../src/init/derive.ts";
import type { Observation } from "../src/init/observe.ts";
import { nearby } from "../src/investigate/cases.ts";
import { parseManifest } from "../src/manifest.ts";
import { outputFor } from "../src/project.ts";

const HOME = fileURLToPath(new URL("..", import.meta.url));
let folder: string;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "mtool-init-"));
  await cp(join(HOME, "samples", "express-shop"), folder, { recursive: true });
  await symlink(join(HOME, "node_modules"), join(folder, "node_modules"), "junction");
  await writeFile(join(folder, ".env"), "DB_HOST=db.real.example\nDB_USER=real\nDB_PASSWORD=real-secret\nDB_NAME=production\nSTRIPE_SECRET_KEY=sk_live_real\nCURRENCY=PKR\n");
});
after(async () => { await rm(folder, { recursive: true, force: true }); await rm(outputFor(folder), { recursive: true, force: true }); });

const mtool = (args: string[], answers: string[] = []) => new Promise<{ code: number | null; output: string }>((done) => {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(HOME, "src", "cli.ts"), ...args], { cwd: HOME, env: process.env });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  child.stdin.end(answers.map((a) => `${a}\n`).join(""));
  child.once("close", (code) => done({ code, output }));
});
const ANSWERS = ["yes", "/", "2", "1", "Ali", "2", "false", "1", "Ali", "2", "true", "", "", "", "", "2500", "2800"];

test("setup learns an ordinary project and the check then finds its bug", { timeout: 180_000 }, async () => {
  const { code, output } = await mtool(["init", folder], ANSWERS);
  assert.equal(code, 0, output);
  const text = await readFile(join(folder, "mtool.manifest.json"), "utf8");
  const m = parseManifest(text);
  assert.doesNotMatch(text + output, /real-secret|sk_live_real|db\.real\.example/, "no secret is stored or shown");
  assert.equal(m.app.env!.DB_HOST, "{db_host}");
  assert.equal(m.app.env!.STRIPE_SECRET_KEY, "mtool-disabled");
  assert.equal(m.app.env!.CURRENCY, undefined);
  assert.deepEqual(m.stage_rules.map((r) => `${r.left.source} ${r.right.source}`), ["expected api", "api database", "api browser", "api browser"]);
  assert.doesNotMatch(m.database.sql, /tracking/, "a value that changes on every run proves nothing");
  const check = await mtool(["check", "current", "--project", folder]);
  assert.equal(check.code, 1, check.output);
  assert.match(check.output, /first seen at database: api total_amount is 2800; database total_amount is 2500\.00/);
});
test("nothing runs and nothing is written without a yes", async () => {
  await rm(join(folder, "mtool.manifest.json"), { force: true });
  const { code, output } = await mtool(["init", folder], ["no"]);
  assert.equal(code, 1);
  assert.match(output, /Nothing was written/);
  await assert.rejects(readFile(join(folder, "mtool.manifest.json")));
});
test("a fixed database is refused before anything starts", async () => {
  const file = join(folder, "db", "index.js"), original = await readFile(file, "utf8");
  await writeFile(file, 'const { Pool } = require("pg");\nmodule.exports = new Pool({\n  host: "db.real.example",\n  user: "real",\n  password: "x",\n});\n');
  await assert.rejects(detect(folder), /db\/index\.js, line 3 always connects to one fixed database/);
  await writeFile(file, original);
});
test("fixed connections are told apart from configurable ones", () => {
  assert.equal(fixedDatabase('const url = "postgres://u:p@host/db";'), 1);
  assert.equal(fixedDatabase('const url = process.env.DATABASE_URL || "postgres://localhost/dev";'), null);
  assert.equal(fixedDatabase('// const url = "postgres://u:p@host/db"\n/* "postgres://x" */'), null);
  assert.equal(fixedDatabase('smtp({ host: "mail.example" })'), null);
});
test("variables and start scripts are recognised", () => {
  const names = { DATABASE_URL: "{database_url}", POSTGRES_HOST: "{db_host}", DB_PORT: "{db_port}", PGUSER: "{db_user}", DB_PASSWORD: "{db_password}", DB_NAME: "{db_name}", PORT: null, JWT_SECRET: null };
  for (const [name, part] of Object.entries(names)) assert.equal(databaseVariable(name), part, name);
  assert.equal(databaseVariable("MAIN", "postgresql://a@b/c"), "{database_url}");
  assert.deepEqual(direct("nodemon --watch src server.js"), null);
  assert.deepEqual(direct("NODE_ENV=dev node --env-file=.env src/server.js"), ["node", "src/server.js"]);
  assert.equal(direct("concurrently \"a\" \"b\""), null);
  assert.equal(direct("node build.js && node server.js"), null);
});
test("numbers, nested answers and names are read", () => {
  for (const [text, n] of [["Total: Rs 1,250.50", "1250.50"], ["1,25,000", "125000"], ["-3", "-3"], ["none", null]] as const) assert.equal(firstNumber(text), n);
  assert.deepEqual(readApi({ a: { b: 0 } }, { name: "x", path: "a.b" }), { name: "x", value: 0 });
  assert.deepEqual(readApi(null, "a"), { name: "a", value: undefined });
  assert.ok(similar("order.totalAmount", "grand_total"));
  assert.ok(!similar("order.totalAmount", "discount"));
  assert.deepEqual(nearby({ name: "x", qty: 2 }), [{ name: "x", qty: 3 }, { name: "x", qty: 5 }]);
});
test("an answer that cannot be connected gives a reason, not a guess", () => {
  const o = (over: Partial<Observation>): Observation => ({ inputs: { n: 1 }, api: { method: "POST", path: "/x", status: 201, values: { ok: true } }, problem: null, rows: [], texts: [], logs: [], ...over });
  const three = (x: Observation) => derive([x, x, x]);
  assert.throws(() => three(o({})), /wrote nothing to the temporary database/);
  assert.throws(() => three(o({ rows: [{ operation: "INSERT", schema: "public", table: "notes", key: "id", row: { id: 1 }, types: {} }] })), /names no saved row.*notes/);
  assert.throws(() => three(o({ problem: "POST /x answered with status 500" })), /working case did not get far enough/);
});
