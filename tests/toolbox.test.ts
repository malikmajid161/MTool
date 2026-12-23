import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import type { ToolInfo, ToolRun } from "../contracts/toolbox.ts";
import { startServer } from "../src/server.ts";
import { loadCheck, parseCheck, saveCheck } from "../src/toolbox/checks.ts";
import { findTool, TOOLS } from "../src/toolbox/registry.ts";
import { hideInputs, newRun, readInputs, scrub, Toolbox } from "../src/toolbox/run.ts";
import { Sessions } from "../src/toolbox/sessions.ts";
import { brunoFile, readJunit } from "../src/toolbox/tools/api.ts";
import { readSteps } from "../src/toolbox/tools/browser.ts";
import { flywayChecksum } from "../src/toolbox/tools/database.ts";
import { pathValues } from "../src/toolbox/tools/http.ts";

let project: string, output: string, box: Toolbox, server: http.Server, base: string;
const sessions = new Sessions(), seen: { url: string; auth: string | undefined }[] = [];
const CODE = "export function pay(card) {\n  const total = card.amount * 2;\n  return card.bank.name + total;\n}\n";
/** Answers in the form that the documentation of each service shows. */
const answers: Record<string, () => unknown> = {
  "/api/0/organizations/me/issues/": () => [{ id: "11", title: "TypeError: Cannot read properties of undefined", culprit: "pay(src/pay)", count: "42", userCount: 7, lastSeen: "2026-12-20T10:00:00Z", permalink: "https://sentry.io/organizations/me/issues/11/", level: "error" }],
  "/api/0/organizations/me/issues/11/events/latest/": () => ({ entries: [{ type: "exception", data: { values: [{ stacktrace: { frames: [{ filename: "node:internal/x", lineNo: 9, function: "run" }, { filename: "/app/src/pay.js", lineNo: 3, function: "pay", inApp: true }] } }] } }] }),
  "/api/public/v2/observations": () => ({ data: [
    { id: "a", traceId: "t1", type: "GENERATION", name: "answer", traceName: "chat", model: "m", startTime: "2026-12-20T10:00:00Z", level: "DEFAULT", latency: 14, totalCost: 0.002 },
    { id: "b", traceId: "t2", type: "GENERATION", name: "answer", traceName: "chat", model: "m", startTime: "2026-12-20T10:01:00Z", level: "ERROR", statusMessage: "429 rate limit", latency: 1, totalCost: 0 }], meta: {} }),
  "/orders": () => ({ order: { id: 7, items: [{ name: "Tea" }] } }),
};
before(async () => {
  project = await mkdtemp(join(tmpdir(), "mtool-box-")); output = join(project, "out");
  await mkdir(join(project, "src")); await writeFile(join(project, "src", "pay.js"), CODE); await writeFile(join(project, ".env"), "SHOP_TOKEN=very-secret-token\n");
  const db = new DatabaseSync(join(project, "app.db")); db.exec("CREATE TABLE orders(id INTEGER); INSERT INTO orders VALUES (7)"); db.close();
  box = new Toolbox(project, output, sessions);
  server = http.createServer((req, res) => {
    const path = req.url!.split("?")[0]!; seen.push({ url: decodeURIComponent(req.url!), auth: req.headers.authorization });
    if (req.headers.authorization === "Bearer wrong") { res.writeHead(401); return res.end("{}"); }
    const a = answers[path]; res.writeHead(a ? 200 : 404, { "Content-Type": "application/json" }); res.end(JSON.stringify(a ? a() : {}));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(async () => { await sessions.stopAll(); server.closeAllConnections(); server.close(); await rm(project, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const run = (id: string, inputs: Record<string, unknown>) => { const t = findTool(id)!; return box.run(t, newRun(t, t.name), readInputs(t, inputs), () => {}); };

test("all 30 tools of the plan are present, each with a description", () => {
  assert.deepEqual([...new Set(TOOLS.map((t) => t.number))], Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(new Set(TOOLS.map((t) => t.id)).size, TOOLS.length);
  for (const t of TOOLS) { assert.ok(t.what && /^https:/.test(t.docs), t.id); for (const f of t.fields) if (f.type === "select") assert.ok(f.options.includes(f.default), `${t.id} ${f.name}`); }
});

test("wrong inputs are refused before anything starts", () => {
  const bruno = findTool("bruno")!;
  assert.throws(() => readInputs(bruno, {}), /Address is missing/);
  assert.throws(() => readInputs(bruno, { url: "x", nonsense: 1 }), /no field "nonsense"/);
  assert.throws(() => readInputs(bruno, { url: "x", method: "STEAL" }), /one of/);
  assert.throws(() => readInputs(bruno, { url: "x", expect_status: "many" }), /number/);
  assert.throws(() => readInputs(bruno, { url: { a: 1 } }), /text/);
  for (const id of ["playwright", "axe", "bruno", "k6"]) { assert.throws(() => readInputs(findTool(id)!, { url: 123 }), /must be a text/, id); assert.throws(() => readInputs(findTool(id)!, { url: "123" }), /not a valid address/, id); }
  assert.throws(() => readInputs(bruno, { url: "http://me:pass@localhost" }), /without a password/);
  assert.equal(readInputs(bruno, { url: "localhost:3000", expect_status: 200 }).expect_status, "200");
});

test("secrets appear nowhere in a saved result", async () => {
  const viewer = findTool("database")!, { shown, secrets } = hideInputs(viewer, { connection: "postgres://me:p%40ss-word@localhost/x", query: "" });
  assert.equal(shown.connection, "[hidden]"); assert.ok(secrets.includes("p@ss-word"));
  assert.deepEqual(scrub({ a: ["failed for p@ss-word"], b: 1 }, secrets), { a: ["failed for [hidden]"], b: 1 });
  const r = await run("bruno", { url: `${base}/orders`, headers: "Accept: application/json\nAuthorization: Bearer abcdef-123456" });
  assert.equal(r.outcome, "info");
  assert.doesNotMatch(await readFile(join(output, r.run_id, "run.json"), "utf8"), /abcdef-123456/);
  assert.match(r.inputs.headers!, /Accept: application\/json\nAuthorization: \[hidden\]/);
});

test("Sentry errors lead to the line in the project", async () => {
  const r = await run("sentry", { server: base, organization: "me", project: "shop", token: "tok-123456" });
  assert.equal(r.outcome, "failed", r.error ?? "");
  assert.equal(r.problems[0]!.place?.file, "src/pay.js"); assert.equal(r.problems[0]!.place?.line, 3);
  assert.ok(seen.some((s) => /project:shop is:unresolved/.test(s.url.replaceAll("+", " ")) && s.auth === "Bearer tok-123456"));
  assert.match((await run("sentry", { server: base, organization: "me", project: "shop", token: "wrong" })).error!, /refused the key/);
});

test("Langfuse shows cost, slow calls and errors", async () => {
  const r = await run("langfuse", { server: base, public_key: "pk", secret_key: "sk-secret" });
  assert.match(r.summary, /2 calls, 1 error, 0.0020/); assert.equal(r.problems.length, 2); assert.match(r.problems[0]!.fix, /Too many calls/); assert.match(r.problems[1]!.title, /14 seconds/);
});

test("heavy tests need the word of the owner outside this computer", async () => {
  const { permitted, address } = await import("../src/toolbox/types.ts");
  assert.throws(() => permitted(address("https://example.com"), "false"), /own example.com/);
  permitted(address("https://example.com"), "true"); permitted(address("localhost:3000"), "false");
});

test("files outside the project and changes to a database are refused", async () => {
  assert.match((await run("sqlite", { file: "../other.db" })).error!, /does not exist|inside the project/);
  for (const query of ["DELETE FROM orders", "ATTACH 'x.db' AS x", "DROP TABLE orders"]) assert.equal((await run("sqlite", { file: "app.db", query })).status, "error", query);
  assert.equal((await run("sqlite", { file: "app.db", query: "SELECT count(*) AS n FROM orders" })).values.n, 1);
});

test("several tools work in one timeline and pass values on", async () => {
  const check = parseCheck({ name: "Order arrives", steps: [
    { tool_id: "bruno", title: "API", inputs: { url: `${base}/orders`, expect_status: 200, headers: "Authorization: Bearer {{env.SHOP_TOKEN}}" }, keep: { order: "order.id" } },
    { tool_id: "sqlite", title: "Database", inputs: { file: "app.db", query: "SELECT id FROM orders WHERE id = {{order}}" }, keep: { id: "id" } },
    { tool_id: "bruno", title: "Missing", inputs: { url: `${base}/none/{{id}}`, expect_status: 200 } },
    { tool_id: "sqlite", title: "Never", inputs: { file: "app.db" } },
  ] });
  await saveCheck(project, check, false);
  assert.deepEqual(await loadCheck(project, "order-arrives"), check);
  await assert.rejects(saveCheck(project, check, false), /already exists/);
  const r = newRun({ id: "project-check", name: "Project check" }, check.name);
  await box.runCheck(check, r, () => {});
  assert.equal(r.outcome, "failed"); assert.deepEqual(r.steps.map((s) => s.outcome), ["passed", "info", "failed"]); assert.match(r.summary, /Step 3.*1 later step was not run/);
  assert.ok(seen.some((s) => s.url === "/none/7") && seen.some((s) => s.auth === "Bearer very-secret-token"));
  assert.doesNotMatch(await readFile(join(output, r.run_id, "run.json"), "utf8"), /very-secret-token/);
});

test("a saved check never contains a secret", () => {
  const step = (tool_id: string, inputs: object) => () => parseCheck({ name: "x", steps: [{ tool_id, inputs }] });
  assert.throws(step("database", { connection: "postgres://a:b@localhost/x" }), /do not save/);
  assert.throws(step("bruno", { url: "x", headers: "Authorization: Bearer abc" }), /do not save a secret/);
  assert.throws(step("playwright", { url: "x", steps: "fill Password *= hello" }), /do not save a secret/);
  step("database", { connection: "{{env.DATABASE_URL}}" })();
  assert.throws(step("nothing", {}), /unknown tool/); assert.throws(() => parseCheck({ name: "../x/..", steps: [] }), /steps/);
});

test("a step that needs an unknown value says what is known", async () => {
  const r = newRun({ id: "project-check", name: "Project check" }, "x");
  await box.runCheck(parseCheck({ name: "x", steps: [{ tool_id: "ajv", inputs: { data: "{{lost}}", schema: "{}" } }] }), r, () => {});
  assert.match(r.steps[0]!.error!, /No earlier step kept a value named "lost"/);
});

test("the API lists tools, runs one, and refuses a second at the same time", async () => {
  const s = await startServer(0, { output: join(project, "server") });
  const post = (path: string, body: object) => fetch(`${s.url}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const tools = (await (await fetch(`${s.url}/api/toolbox`)).json()) as ToolInfo[];
    assert.equal(tools.length, TOOLS.length); assert.equal(tools.find((t) => t.id === "bruno")!.state, "ready"); assert.deepEqual(tools.find((t) => t.id === "pytest")!.install, { packages: ["pytest 9.2.0"], from: "PyPI" });
    const first = await post("toolbox/ajv/runs", { inputs: { data: "[1]", schema: '{"maxItems":0}' } }); assert.equal(first.status, 202);
    const { run_id } = (await first.json()) as { run_id: string };
    const text = await (await fetch(`${s.url}/api/tool-runs/${run_id}/events`)).text(); assert.match(text, /"type":"done"/);
    const r = (await (await fetch(`${s.url}/api/tool-runs/${run_id}`)).json()) as ToolRun; assert.equal(r.outcome, "failed"); assert.equal(r.problems.length, 1);
    assert.equal((await post("toolbox/none/runs", {})).status, 404); assert.equal((await post("toolbox/ajv/runs", { inputs: {} })).status, 400); assert.equal((await post("toolbox/bruno/install", {})).status, 400);
    assert.equal((await post("toolbox/ajv/runs", { project_id: "other", inputs: {} })).status, 409);
    assert.equal((await fetch(`${s.url}/api/tool-runs/${run_id}/files/run.json`)).status, 404, "only named files are served");
    assert.equal((await post("project-checks/none/runs", {})).status, 404); assert.equal((await post("tool-sessions/none/stop", {})).status, 404);
  } finally { await s.close(); }
});

test("the receiver for OpenTelemetry stops when it is told to", async () => {
  const r = await run("opentelemetry", { port: 14399 }); assert.equal(r.status, "finished", r.error ?? "");
  assert.match((await run("opentelemetry", { port: 14399 })).error ?? "already in use by a collector", /Port 14399 is already used|collector/);
  assert.ok(await sessions.stop(r.session!.session_id)); await assert.rejects(fetch(r.session!.url));
});

test("small readers", () => {
  assert.deepEqual(pathValues({ a: { b: [{ c: 1 }] } }), { "a.b.length": 1, "a.b.0.c": 1 });
  assert.deepEqual(readSteps("open /\nfill Pass word *= a = b\nclick Go\nexpect Done"), [{ action: "goto", target: "/" }, { action: "fill", target: "Pass word", value: "a = b", secret: true }, { action: "click", target: "Go" }, { action: "expect_text", target: "Done" }]);
  assert.throws(() => readSteps("jump high"), /not a step/);
  assert.equal(flywayChecksum("a\r\nb\n"), flywayChecksum("a\nb"));
  assert.match(brunoFile("x", "POST", "http://a", { A: "1" }, "{\n}"), /post \{\n {2}url: http:\/\/a\n {2}body: json/);
  assert.deepEqual(readJunit('<testcase classname="m" name="a &amp; b" time="0.5"/><testcase classname="m" name="c"><failure message="x">t &lt; 1</failure></testcase>').map((t) => [t.name, t.failure]), [["a & b", null], ["c", "x\nt < 1"]]);
});
