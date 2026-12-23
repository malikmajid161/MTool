/**
 * Runs every tool with its real program on a small project that has known faults.
 * A tool passes when it finds the fault and also accepts what is right.
 * Services run where their address is given, such as MTOOL_TEST_LOKI=http://localhost:3100.
 */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ToolRun } from "../../contracts/toolbox.ts";
import { startPostgres } from "../environment.ts";
import { execute } from "../health/tools.ts";
import { findProgram, install } from "./install.ts";
import { findTool, TOOLS } from "./registry.ts";
import { newRun, readInputs, Toolbox } from "./run.ts";
import { Sessions } from "./sessions.ts";
import { parseCheck } from "./checks.ts";

const only = process.argv.slice(2), project = await mkdtemp(join(tmpdir(), "mtool-tools-")), sessions = new Sessions(), box = new Toolbox(project, join(project, "..", `${project.split(/[\\/]/).at(-1)}-out`), sessions);
const put = async (file: string, text: string) => { await mkdir(join(project, file, ".."), { recursive: true }); await writeFile(join(project, file), text); };
const results = new Map<string, { state: "works" | "FAILS" | "not run"; notes: string[] }>();
const env = (name: string) => process.env[`MTOOL_TEST_${name}`];

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shop</title><link rel="icon" href="data:,"></head><body><main><h1>Welcome</h1><label for="name">Name</label><input id="name"><button id="go" onclick="document.getElementById('out').textContent='Hello '+document.getElementById('name').value">Greet</button><button class="cart-icon"><svg width="24" height="24"></svg></button><p id="out"></p></main></body></html>`;
const orders = [{ id: 1, product: "Tea", quantity: 2 }];
const app = http.createServer((req, res) => {
  const send = (status: number, body: unknown, type = "application/json") => { res.writeHead(status, { "Content-Type": type }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
  if (req.url === "/") return send(200, page, "text/html");
  if (req.url === "/good") return send(200, page.replace(/<button class="cart-icon">.*?<\/button>/, ""), "text/html");
  if (req.url === "/react") return send(200, `<!doctype html><html lang="en"><title>React</title><div id="root"></div><script src="/react.js"></script></html>`, "text/html");
  if (req.url === "/react.js") return void execute(["node", "-e", ""], project, 5).then(async () => { send(200, await readFile(join(project, "bundle.js"), "utf8").catch(() => ""), "text/javascript"); });
  if (req.url === "/api/orders" && req.method === "GET") return send(200, orders);
  if (req.url === "/api/orders" && req.method === "POST") { let t = ""; req.on("data", (d) => (t += d)).on("end", () => { let b: { quantity?: number }; try { b = JSON.parse(t); } catch { return send(400, { message: "Send JSON" }); } if (typeof b !== "object" || !b) return send(400, { message: "Send an order" }); if (typeof b.quantity === "number" && b.quantity > 1000) return send(500, { message: "crash" }); if (!Number.isInteger(b.quantity) || b.quantity! < 1) return send(400, { message: "Wrong quantity" }); send(201, { id: 2, quantity: b.quantity }); }); return; }
  if (req.url === "/slow") return void setTimeout(() => send(200, {}), 700);
  send(404, { message: "Not found" });
});
await new Promise<void>((done) => app.listen(0, "0.0.0.0", done));
const port = (app.address() as { port: number }).port, base = `http://127.0.0.1:${port}`;
/** The same app, as a program in a container sees it. */
const outside = `http://${env("HOST") ?? "host.docker.internal"}:${port}`;

const run = async (id: string, inputs: Record<string, unknown> = {}) => { const tool = findTool(id)!; return box.run(tool, newRun(tool, tool.name), readInputs(tool, inputs), () => {}); };
async function test(id: string, work: () => Promise<void>, reason?: string | false) {
  if (only.length && !only.includes(id)) return;
  const tool = findTool(id)!, note = results.get(id) ?? { state: "works" as const, notes: [] };
  results.set(id, note);
  if (reason) { Object.assign(note, { state: "not run", notes: [reason] }); return; }
  const started = Date.now();
  try { if (tool.needs && "packages" in tool.needs) await install(tool, () => {}); await work(); note.notes.push(`${((Date.now() - started) / 1000).toFixed(1)} s`); } catch (e) { note.state = "FAILS"; note.notes.push((e as Error).message.slice(0, 1200)); }
  console.log(`${note.state === "works" ? "PASS" : "FAIL"}  ${String(tool.number).padStart(2)} ${id}: ${note.notes.join("; ")}`);
}
function expect(r: ToolRun, outcome: ToolRun["outcome"] | "error", has: RegExp | ((r: ToolRun) => boolean), what = ""): ToolRun {
  const text = JSON.stringify(r);
  if ((r.status === "error" ? "error" : r.outcome) !== outcome || !(typeof has === "function" ? has(r) : has.test(text))) throw new Error(`${what} expected ${outcome} with ${has}, got ${r.status === "error" ? `error: ${r.error}` : `${r.outcome}: ${r.summary} ${JSON.stringify(r.problems.map((p) => [p.title, p.place?.file, p.place?.line])).slice(0, 500)} ${JSON.stringify(r.values).slice(0, 200)}`}`);
  return r;
}
const line = (file: string, n: number) => (r: ToolRun) => r.problems.some((p) => p.place?.file === file && p.place.line === n);
const until = async (work: () => Promise<boolean>, seconds: number) => { for (const end = Date.now() + seconds * 1000; ;) { if (await work().catch(() => false)) return; if (Date.now() > end) throw new Error(`Nothing after ${seconds} seconds`); await new Promise((r) => setTimeout(r, 500)); } };

await put("package.json", JSON.stringify({ name: "sample", private: true, type: "module" }));
const source = page.replaceAll("><", ">\n<"), CART = source.split("\n").findIndex((l) => l.includes("cart-icon")) + 1;
await put("index.html", source);
const openapi = { openapi: "3.0.3", info: { title: "Orders API", version: "1.0.0" }, paths: { "/api/orders": {
  get: { operationId: "list", responses: { 200: { description: "ok", content: { "application/json": { schema: { type: "array", items: { type: "object", required: ["id", "quantity"], properties: { id: { type: "integer", example: 7 }, product: { type: "string", example: "Tea" }, quantity: { type: "integer", example: 3 } } } }, examples: { list: { value: [{ id: 7, product: "Tea", quantity: 3 }] } } } } } } },
  post: { operationId: "create", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["quantity"], properties: { quantity: { type: "integer", minimum: 1 } } } } } }, responses: { 201: { description: "made" }, 400: { description: "wrong" } } },
} } };
await put("openapi.json", JSON.stringify(openapi, null, 2));

try {
  await test("playwright", async () => {
    expect(await run("playwright", { url: base, steps: "open /\nfill Name *= Topsecret\nclick Greet\nexpect Hello" }), "passed", (r) => r.files[0] === undefined || !JSON.stringify(r).includes("Topsecret"));
    expect(await run("playwright", { url: base, steps: "open /\nclick Buy" }), "failed", /Buy/);
  });
  await test("testing-library", async () => { expect(await run("testing-library", { url: base }), "failed", line("index.html", CART)); expect(await run("testing-library", { url: `${base}/good` }), "passed", /greet/i); });
  await test("axe", async () => { expect(await run("axe", { url: base }), "failed", line("index.html", CART)); expect(await run("axe", { url: `${base}/good` }), "passed", /./); });
  await test("lighthouse", async () => { expect(await run("lighthouse", { url: base, minimum: 10 }), "passed", (r) => r.metrics.some((m) => m.name === "Performance" && m.value > 10)); expect(await run("lighthouse", { url: `${base}/good`, minimum: 10, device: "desktop" }), "passed", /Main content/); expect(await run("lighthouse", { url: base, minimum: 10 }), "passed", /Compared with the last run/); });
  await test("vitest", async () => {
    await put("src/sum.js", "export function sum(a, b) {\n  if (a === null) throw new Error('no number');\n  return a + b;\n}\n");
    await put("src/sum.test.js", "import { expect, test } from 'vitest';\nimport { sum } from './sum.js';\ntest('adds', () => expect(sum(1, 2)).toBe(3));\ntest('adds wrongly', () => {\n  expect(sum(1, 1)).toBe(3);\n});\ntest('crashes', () => { sum(null, 1); });\n");
    if ((await execute(["npm", "i", "--no-audit", "--no-fund", "vitest", "react@19", "react-dom@19", "esbuild"], project, 300)).code !== 0) throw new Error("npm failed");
    expect(await run("vitest"), "failed", (r) => line("src/sum.test.js", 5)(r) && line("src/sum.js", 2)(r) && /1 of 3/.test(r.summary));
  });
  await test("react", async () => {
    await put("src/app.jsx", "import React, { useState } from 'react';\nimport { createRoot } from 'react-dom/client';\nfunction Row({ name }) {\n  return <li>{name}</li>;\n}\nfunction App() {\n  const [count, setCount] = useState(0);\n  return <main><button onClick={() => setCount(count + 1)}>Add</button><p>Count {count}</p><Row name=\"Tea\" /></main>;\n}\ncreateRoot(document.getElementById('root')).render(<App />);\n");
    if ((await execute(["npx", "esbuild", "src/app.jsx", "--bundle", "--minify-whitespace", "--jsx=transform", "--outfile=bundle.js", "--define:process.env.NODE_ENV=\"production\""], project, 60)).code !== 0) throw new Error("esbuild failed");
    const r = await run("react", { url: `${base}/react`, steps: "click Add\nclick Add\nclick Add\nclick Add\nexpect Count 4" });
    expect(r, "failed", (x) => line("src/app.jsx", 3)(x) && x.tables[0]!.rows.some((row) => String(row[0]) === "App" && String(row[2]) === "[4]"));
    expect(await run("react", { url: base }), "error", /does not use React/);
  });
  await test("storybook", async () => {
    await put("stories/Button.stories.js", "export default { title: 'Button', render: () => '<button>Save</button>' };\nexport const Save = {};\n");
    await put(".storybook/main.js", "export default { framework: '@storybook/html-vite', stories: ['../stories/*.stories.js'], core: { disableTelemetry: true } };\n");
    if ((await execute(["npm", "i", "--no-audit", "--no-fund", "storybook", "@storybook/html-vite", "vite"], project, 400)).code !== 0) throw new Error("npm failed");
    const r = expect(await run("storybook"), "info", /Button/); await sessions.stop(r.session!.session_id);
    if (await fetch(r.session!.url).then(() => true, () => false)) throw new Error("It still runs after it was stopped");
  });
  await test("pytest", async () => {
    await put("py/shop.py", "def total(price, amount):\n    if amount < 0:\n        raise ValueError('negative')\n    return price * amount\n");
    await put("py/test_shop.py", "from shop import total\n\ndef test_ok():\n    assert total(2, 3) == 6\n\ndef test_wrong():\n    assert total(2, 3) == 7\n\ndef test_error():\n    total(2, -1)\n");
    expect(await run("pytest", { path: "py" }), "failed", (r) => line("py/test_shop.py", 7)(r) && line("py/shop.py", 3)(r) && /1 of 3/.test(r.summary)); expect(await run("pytest", { path: "py", filter: "ok" }), "passed", /1 of 1/);
  });

  const schema = JSON.stringify({ type: "array", items: { type: "object", required: ["id", "price"], properties: { quantity: { type: "string" } } } });
  await test("bruno", async () => {
    expect(await run("bruno", { url: `${base}/api/orders`, method: "POST", body: '{"quantity":2}', expect_status: 201, headers: "Authorization: Bearer abcdef123", save_as: "Create order" }), "passed", (r) => r.values["quantity"] === 2 && !JSON.stringify(r).includes("abcdef123"));
    expect(await run("bruno", { url: `${base}/api/orders`, schema }), "failed", /price/);
    expect(await run("bruno", { url: `${base}/none`, expect_status: 200 }), "failed", /404/);
  });
  await test("bruno-collection", async () => {
    await put("api-collection/bruno.json", JSON.stringify({ version: "1", name: "API", type: "collection" }));
    await put("api-collection/list.bru", `meta {\n  name: list\n  type: http\n  seq: 2\n}\n\nget {\n  url: ${base}/api/orders\n  body: none\n  auth: none\n}\n\nassert {\n  res.status: eq 200\n  res.body[0].quantity: eq 5\n}\n\ntests {\n  test("has orders", function () {\n    expect(res.getBody().length).to.equal(1);\n  });\n}\n`);
    expect(await run("bruno-collection"), "failed", (r) => /quantity/.test(r.problems[0]?.title ?? "") && /2 of 3 checks/.test(r.summary));
  });
  await test("ajv", async () => { expect(await run("ajv", { data: `${base}/api/orders`, schema }), "failed", /price/); expect(await run("ajv", { data: '{"mail":"x"}', schema: '{"properties":{"mail":{"type":"string","format":"email"}}}' }), "failed", /email/); expect(await run("ajv", { data: "[]", schema }), "passed", /agreed/); });
  await test("prism", async () => { const r = expect(await run("prism"), "info", /pretend/), body = await (await fetch(`${r.session!.url}/api/orders`)).json(); await sessions.stop(r.session!.session_id); if (JSON.stringify(body) !== '[{"id":7,"product":"Tea","quantity":3}]') throw new Error(`Prism answered ${JSON.stringify(body)}`); });
  await test("msw", async () => { for (const [scenario, seen] of [["Empty list", /status 200/], ["Server error", /status 500/], ["Slow answer", /no answer/], ["No connection", /broken/], ["Not signed in", /401/]] as const) expect(await run("msw", { scenario, url: `${base}/api/orders`, ...(scenario === "Empty list" && { file: "tests/mocks/empty.js" }) }), "passed", (r) => seen.test(r.summary)); expect(await run("msw", { url: `${base}/api/orders`, file: "tests/mocks/empty.js" }), "error", /already exists/); expect(await run("msw", { url: base, file: "../x.js" }), "error", /inside/); });
  await test("wiremock", async () => {
    const r = expect(await run("wiremock", { delay: 600, status: 503, body: '{"paid":false}' }), "info", /503/), t = Date.now(), a = await fetch(`${r.session!.url}/payments`, { method: "POST" }); await sessions.stop(r.session!.session_id);
    if (a.status !== 503 || Date.now() - t < 550) throw new Error("The delay or status is missing");
    const f = await run("wiremock", { fault: "CONNECTION_RESET_BY_PEER" }), broken = await fetch(`${f.session!.url}/payments`, { method: "POST" }).then(() => false, () => true); await sessions.stop(f.session!.session_id); if (!broken) throw new Error("The fault does not work");
  }, !findProgram(["java"]) && "needs Java");
  await test("schemathesis", async () => { expect(await run("schemathesis", { url: base, examples: 40 }), "failed", /POST \/api\/orders.*[Ss]erver error/); expect(await run("schemathesis", { url: "https://example.com" }), "error", /own/); });
  await test("k6", async () => { expect(await run("k6", { url: `${base}/api/orders`, visitors: 5, seconds: 3 }), "passed", /requests/); expect(await run("k6", { url: `${base}/slow`, visitors: 2, seconds: 3, limit: 300 }), "failed", /longer/); expect(await run("k6", { url: `${base}/none`, visitors: 2, seconds: 2 }), "failed", /fail under load/); }, !findProgram(["k6"]) && "k6 is not installed");
  await test("microcks", async () => {
    const server = env("MICROCKS")!, form = new FormData(); form.append("file", new Blob([JSON.stringify(openapi)]), "openapi.json");
    const up = await fetch(`${server}/api/artifact/upload?mainArtifact=true`, { method: "POST", body: form }); if (up.status !== 201) throw new Error(`Upload: ${up.status} ${await up.text()}`);
    expect(await run("microcks", { server, service: "Orders API:1.0.0", endpoint: outside }), "passed", /GET \/api\/orders/);
    expect(await run("microcks", { server, service: "Orders API:1.0.0", endpoint: `${outside}/none` }), "failed", /breaks the contract/);
  }, !env("MICROCKS") && "no Microcks server");

  await test("sqlite", async () => { const db = new DatabaseSync(join(project, "app.db")); db.exec("CREATE TABLE orders(id INTEGER, product TEXT); INSERT INTO orders VALUES (1,'Tea'),(2,'Milk')"); db.close(); expect(await run("sqlite", { file: "app.db" }), "info", /Milk/); expect(await run("sqlite", { file: "app.db", query: "DELETE FROM orders" }), "error", /readonly/); expect(await run("sqlite", { file: "app.db", query: "SELECT count(*) AS n FROM orders" }), "info", (r) => r.values.n === 2); expect(await run("sqlite", { file: "../x.db" }), "error", /./); });
  await test("duckdb", async () => { await put("sales.csv", "city,amount\nLahore,10\nLahore,20\nWah,5\n"); expect(await run("duckdb", { file: "sales.csv", query: "SELECT city, sum(amount) AS total FROM data GROUP BY city ORDER BY total DESC" }), "info", (r) => r.tables[0]!.rows[0]![0] === "Lahore" && Number(r.tables[0]!.rows[0]![1]) === 30); expect(await run("duckdb", { file: "sales.csv", query: "SELECT * FROM read_csv_auto('/etc/passwd')" }), "error", /./); });
  await test("database", async () => {
    const postgres = await startPostgres(), pg = (await import("pg")).default, client = new pg.Client({ connectionString: postgres.url });
    try {
      await client.connect(); await client.query("CREATE TABLE orders(id int, product text); INSERT INTO orders VALUES (1,'Tea'),(2,'Milk')"); await client.end();
      const connection = postgres.url;
      expect(await run("database", { connection }), "info", (r) => /1 table/.test(r.summary) && !JSON.stringify(r.inputs).includes("mtool:mtool"));
      expect(await run("database", { connection, query: "SELECT * FROM orders WHERE id = 1", expect_rows: 2 }), "failed", /1 row, not 2/);
      for (const query of ["DELETE FROM orders", "COMMIT; DELETE FROM orders", "SET default_transaction_read_only = off"]) await run("database", { connection, query });
      expect(await run("database", { connection, query: "SELECT count(*)::int AS n FROM orders" }), "info", (r) => r.values.n === 2, "after attempts to delete");
    } finally { await postgres.stop(); }
    if (env("MYSQL")) { const connection = env("MYSQL")!; expect(await run("database", { connection }), "info", /MySQL/); expect(await run("database", { connection, query: "SELECT 1 AS one" }), "info", (r) => Number(r.values.one) === 1); for (const query of ["DROP TABLE orders", "WITH x AS (SELECT 1) DELETE FROM orders"]) expect(await run("database", { connection, query }), "error", /./); expect(await run("database", { connection, query: "SELECT count(*) AS n FROM orders" }), "info", (r) => Number(r.values.n) === 2); results.get("database")!.notes.push("MySQL too"); } else results.get("database")!.notes.push("PostgreSQL only");
  });
  await test("flyway", async () => {
    await put("db/migration/V1__orders.sql", "CREATE TABLE orders (id serial PRIMARY KEY);\n"); await put("db/migration/V2__price.sql", "ALTER TABLE orders ADD price int DEFAULT 0;\n");
    expect(await run("flyway"), "passed", /2 ran on an empty/);
    await put("db/migration/V10__bad.sql", "-- text\nALTER TABLE orders\n  ADD COLUMN x int REFERENCES nothing(id);\n"); await put("db/migration/V3__drop.sql", "DROP TABLE old;\n".replace("old", "IF EXISTS old"));
    expect(await run("flyway"), "failed", (r) => r.problems.some((p) => p.place?.file === "db/migration/V10__bad.sql") && line("db/migration/V3__drop.sql", 1)(r));
    if (env("FLYWAY")) { await rm(join(project, "db/migration/V10__bad.sql")); const done = spawnSync(env("FLYWAY")!, [join(project, "db/migration")], { shell: true, encoding: "utf8" }); if (done.status !== 0) throw new Error(`Flyway: ${done.stdout}${done.stderr}`); const connection = env("FLYWAY_DB")!; expect(await run("flyway", { connection }), "passed", /0 not yet/); await put("db/migration/V2__price.sql", "ALTER TABLE orders ADD price int DEFAULT 1;\n"); expect(await run("flyway", { connection }), "failed", /changed after it ran/); results.get("flyway")!.notes.push("compared with a database of the real Flyway"); }
  });
  await test("prisma-studio", async () => {
    await put("schema.prisma", 'datasource db {\n  provider = "postgresql"\n}\nmodel Item {\n  id Int @id\n}\n'); await put("prisma.config.ts", 'import { defineConfig } from "prisma/config";\nexport default defineConfig({ schema: "schema.prisma", datasource: { url: process.env.DATABASE_URL! } });\n');
    if ((await execute(["npm", "i", "--no-audit", "--no-fund", "prisma"], project, 300)).code !== 0) throw new Error("npm failed");
    const postgres = await startPostgres();
    try { const r = expect(await run("prisma-studio", { connection: postgres.url }), "info", /Studio/); const html = await (await fetch(r.session!.url)).text(); await sessions.stop(r.session!.session_id); if (!/<html/i.test(html)) throw new Error("No page"); } finally { await postgres.stop(); }
  });

  await test("opentelemetry", async () => {
    const r = expect(await run("opentelemetry", { port: 14318 }), "info", /14318/);
    const now = Date.now(), t = (ms: number) => `${now + ms}000000`, span = (id: string, parent: string, name: string, from: number, to: number, code = 0) => ({ traceId: "5b8efff798038103d269b633813fc60c", spanId: id, ...(parent && { parentSpanId: parent }), name, kind: 2, startTimeUnixNano: t(from), endTimeUnixNano: t(to), status: { code, ...(code && { message: "card refused" }) } });
    const sent = await fetch("http://127.0.0.1:14318/v1/traces", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: "service.name", value: { stringValue: "shop" } }] }, scopeSpans: [{ spans: [span("eee19b7ec3c1b174", "", "POST /orders", 0, 900), span("eee19b7ec3c1b175", "eee19b7ec3c1b174", "SELECT orders", 10, 810), span("eee19b7ec3c1b176", "eee19b7ec3c1b174", "pay", 820, 880, 2)] }] }] }) });
    if (!sent.ok) throw new Error(`Receiver: ${sent.status}`);
    await until(async () => (await run("opentelemetry-requests")).outcome === "failed", 15);
    results.set("opentelemetry-requests", { state: "works", notes: ["with opentelemetry"] });
    expect(await run("opentelemetry-requests"), "failed", (x) => /pay in shop failed/.test(x.problems[0]?.title ?? "") && /SELECT orders/.test(x.problems[1]?.title ?? "") && x.problems.length === 2);
    await sessions.stop(r.session!.session_id); results.get("opentelemetry")!.notes.push(findProgram(["otelcol", "otelcol-contrib"]) ? "with the real Collector" : "own receiver");
  });
  await test("loki", async () => {
    const server = env("LOKI")!; await until(async () => (await fetch(`${server}/ready`)).ok, 60);
    const pushed = await fetch(`${server}/loki/api/v1/push`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ streams: [{ stream: { job: "shop" }, values: [[`${Date.now()}000000`, "order 1 saved"], [`${Date.now()}000001`, "Error: no stock at src/sum.js:2"]] }] }) }); if (!pushed.ok) throw new Error(`Push: ${pushed.status}`);
    await until(async () => (await run("loki", { server, query: '{job="shop"}' })).tables[0]!.rows.length === 2, 20); expect(await run("loki", { server, query: '{job="shop"}' }), "failed", /no stock/);
  }, !env("LOKI") && "no Loki server");
  await test("jaeger", async () => {
    const server = env("JAEGER")!, now = Date.now();
    await fetch(env("JAEGER_OTLP") ?? "http://localhost:4318/v1/traces", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: "service.name", value: { stringValue: "shop" } }] }, scopeSpans: [{ spans: [{ traceId: "5b8efff798038103d269b633813fc60c", spanId: "eee19b7ec3c1b174", name: "GET /slow", kind: 2, startTimeUnixNano: `${now - 900}000000`, endTimeUnixNano: `${now}000000` }, { traceId: "5b8efff798038103d269b633813fc60c", spanId: "eee19b7ec3c1b175", parentSpanId: "eee19b7ec3c1b174", name: "SELECT", kind: 3, startTimeUnixNano: `${now - 890}000000`, endTimeUnixNano: `${now - 90}000000` }] }] }] }) });
    await until(async () => (await run("jaeger", { server, service: "shop" })).outcome === "failed", 30); expect(await run("jaeger", { server, service: "shop" }), "failed", /% of it is SELECT/); expect(await run("jaeger", { server }), "info", /shop/);
  }, !env("JAEGER") && "no Jaeger server");

  await test("promptfoo", async () => {
    const model = http.createServer((req, res) => { let t = ""; req.on("data", (d) => (t += d)).on("end", () => { const q = JSON.stringify(JSON.parse(t).messages); res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ id: "x", object: "chat.completion", model: "m", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: /Pakistan/.test(q) ? "It is Islamabad." : "I do not know." } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })); }); });
    await new Promise<void>((d) => model.listen(0, "127.0.0.1", d));
    try { await put("promptfooconfig.json", JSON.stringify({ prompts: ["{{q}}"], providers: [{ id: "openai:chat:m", config: { apiBaseUrl: `http://127.0.0.1:${(model.address() as { port: number }).port}/v1`, apiKey: "test" } }], tests: [["Capital of Pakistan?", "Islamabad"], ["Capital of France?", "Paris"]].map(([q, value]) => ({ vars: { q }, assert: [{ type: "icontains", value }] })) })); expect(await run("promptfoo", { config: "promptfooconfig.json" }), "failed", (r) => /1 of 2/.test(r.summary) && /France/.test(r.problems[0]!.title)); } finally { model.closeAllConnections(); model.close(); }
    results.get("promptfoo")!.notes.push(env("OLLAMA") ? "" : "with a test model");
    if (env("OLLAMA")) { const r = await run("promptfoo", { provider: `ollama:chat:${env("OLLAMA_MODEL")}`, prompt: "Repeat this word: {{question}}", tests: "banana => banana" }); if (r.status !== "finished") throw new Error(`Promptfoo with Ollama: ${r.error}`); results.get("promptfoo")!.notes.push("with a real local model"); }
  });
  await test("ollama", async () => { const server = env("OLLAMA")!; expect(await run("ollama", { server }), "info", /installed/); expect(await run("ollama", { server, model: env("OLLAMA_MODEL"), question: "Say hello" }), "info", (r) => r.text.length > 0 && r.metrics[0]!.value > 0); expect(await run("ollama", { server, model: "none", question: "x" }), "error", /ollama pull/); }, !env("OLLAMA") && "no Ollama server");
  await test("netron", async () => { const { writeFile: w } = await import("node:fs/promises"); await w(join(project, "model.onnx"), Buffer.from("080722003a0b0a0131120132220152656c75", "hex")); const r = expect(await run("netron", { file: "model.onnx" }), "info", /drawn/); const html = await (await fetch(r.session!.url)).text(); await sessions.stop(r.session!.session_id); if (!/netron/i.test(html)) throw new Error("No Netron page"); });
  await test("mlflow", async () => {
    const server = env("MLFLOW")!, api = async (path: string, body: object) => (await (await fetch(`${server}/api/2.0/mlflow/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json()) as { experiment_id: string; run: { info: { run_id: string } } };
    const { experiment_id } = await api("experiments/create", { name: `crops-${Date.now()}` });
    for (const [name, value] of [["small", 0.7], ["large", 0.9]] as const) { const { run: { info: { run_id } } } = await api("runs/create", { experiment_id, run_name: name, start_time: Date.now() }); await api("runs/log-metric", { run_id, key: "accuracy", value, timestamp: Date.now() }); await api("runs/update", { run_id, status: name === "small" ? "FAILED" : "FINISHED", end_time: Date.now() }); }
    expect(await run("mlflow", { server, experiment: experiment_id }), "failed", (r) => /large with accuracy 0.9/.test(r.summary) && /small failed/.test(r.problems[0]!.title));
  }, !env("MLFLOW") && "no MLflow server");
  await test("playwright-record", async () => {
    const r = expect(await run("playwright-record", { url: base }), "info", /browser window/); await until(async () => /page\.goto/.test(await readFile(join(box.output, r.run_id, "recorded.spec.js"), "utf8")), 20); await sessions.stop(r.session!.session_id);
  }, !env("SCREEN") && "needs a screen");
  for (const [id, why] of [["sentry", "needs an account, tested against a test server in npm test"], ["langfuse", "needs an account, tested against a test server in npm test"]] as const) await test(id, async () => {}, why);

  if (!only.length) {
    const check = parseCheck({ name: "Order flow", steps: [
      { tool_id: "bruno", title: "Order", inputs: { url: `${base}/api/orders`, method: "POST", body: '{"quantity":2}', expect_status: 201 }, keep: { amount: "quantity" } },
      { tool_id: "sqlite", title: "Database", inputs: { file: "app.db", query: "SELECT {{amount}} AS n" }, keep: { n: "n" } },
      { tool_id: "prism", title: "Pretend API", inputs: {}, keep: { address: "url" } },
      { tool_id: "ajv", title: "Form", inputs: { data: "{{address}}/api/orders", schema: '{"type":"array","minItems":{{n}}}' } },
      { tool_id: "sqlite", title: "Never reached", inputs: { file: "app.db" } },
    ] }), timeline = newRun({ id: "project-check", name: "Project check" }, check.name);
    await box.runCheck(check, timeline, () => {});
    const ok = timeline.outcome === "failed" && timeline.steps.length === 4 && timeline.steps[3]!.outcome === "failed" && /1 later step was not run/.test(timeline.summary) && !sessions.list.length;
    console.log(`${ok ? "PASS" : "FAIL"}  one timeline: ${timeline.summary}`);
    if (!ok) process.exitCode = 1;
  }
} finally { await sessions.stopAll(); app.closeAllConnections(); app.close(); await rm(project, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {}); await rm(box.output, { recursive: true, force: true }).catch(() => {}); }

console.log("");
for (const t of TOOLS) { const r = results.get(t.id); if (r) console.log(`${String(t.number).padStart(2)}  ${t.id.padEnd(23)} ${r.state.padEnd(8)} ${r.notes.filter(Boolean).join("; ").slice(0, 160)}`); }
const failed = [...results.values()].filter((r) => r.state === "FAILS").length, strict = process.env.MTOOL_TEST_ALL === "1" ? [...results].filter(([id, r]) => r.state === "not run" && !["sentry", "langfuse"].includes(id)) : [];
if (failed || strict.length) { console.log(`\n${failed} failed${strict.length ? `, not run: ${strict.map(([id]) => id).join(", ")}` : ""}`); process.exitCode = 1; }
