import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { execute } from "../../health/tools.ts";
import { insideProject } from "../files.ts";
import { address, field, objects, OWN, permitted, plural, problem, table, ToolError, type Context, type Tool } from "../types.ts";
import { pathValues, readHeaders, send, service, type Answer } from "./http.ts";
import { checkSchema, readSchemaInput } from "./schema.ts";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const URL_FIELD = field("url", "Address", { required: true, help: "For example http://localhost:3000/api/orders" });
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));

async function request(c: Context): Promise<{ answer: Answer; url: URL; method: string }> {
  const url = address(c.inputs.url), method = c.inputs.method || "GET";
  const headers = readHeaders(c.inputs.headers), body = c.inputs.body?.trim();
  if (body && ["GET", "HEAD"].includes(method)) throw new ToolError(`${method} cannot send a body. Choose POST, PUT or PATCH`);
  if (body && /^[[{]/.test(body)) {
    try { JSON.parse(body); } catch (e) { throw new ToolError(`The body is not valid JSON: ${(e as Error).message}`); }
    if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
  }
  c.say(`${method} ${url.href}`);
  return { answer: await send(url, { method, headers, ...(body && { body }) }), url, method };
}

const REQUEST_FIELDS = [field("method", "Method", { type: "select", options: METHODS, default: "GET" }), URL_FIELD, field("headers", "Headers", { type: "textarea", help: "One per line, such as Accept: application/json" }), field("body", "Body", { type: "textarea" })];

/** One request in Bruno's own file format, so that Bruno opens it as well. */
export function brunoFile(name: string, method: string, url: string, headers: Record<string, string>, body: string): string {
  const block = (title: string, lines: string[]) => `${title} {\n${lines.map((l) => `  ${l}`).join("\n")}\n}\n`;
  return [block("meta", [`name: ${name}`, "type: http", "seq: 1"]), block(method.toLowerCase(), [`url: ${url}`, `body: ${body ? "json" : "none"}`, "auth: none"]),
    ...(Object.keys(headers).length ? [block("headers", Object.entries(headers).map(([k, v]) => `${k}: ${v}`))] : []), ...(body ? [block("body:json", body.split("\n"))] : [])].join("\n");
}

const bruno: Tool = {
  id: "bruno", number: 8, name: "Bruno API requests", group: "api", kind: "inside", docs: "https://docs.usebruno.com", what: "Sends a request, shows the answer, checks its status, and saves it in a Bruno collection",
  fields: [...REQUEST_FIELDS, field("expect_status", "Expected status", { type: "number", help: "Leave empty to only look" }), field("schema", "Expected form (JSON Schema)", { type: "textarea", help: "A schema, or the path of a schema file" }), field("save_as", "Save as", { help: "Name in the folder api-collection of your project" })],
  async run(c) {
    const { answer: a, url, method } = await request(c);
    const problems = [];
    const wanted = Number(c.inputs.expect_status);
    if (c.inputs.expect_status && a.status !== wanted) problems.push(problem({ title: `${method} ${url.pathname} answered ${a.status}, not ${wanted}`, why: "The page or program that sends this request gets an unexpected answer.", fix: a.status >= 500 ? "Look at the log of your app at this moment. The error is on the server." : a.status === 404 ? "Check the path and the method of the route." : a.status >= 400 ? "Read the answer below. The server refused these values." : "Correct the status in the code or the expectation here.", evidence: [a.text.slice(0, 300)] }));
    if (c.inputs.schema?.trim()) {
      if (a.json === undefined) problems.push(problem({ title: "The answer is not JSON", why: "The schema cannot be checked.", fix: "Answer with JSON and the header Content-Type: application/json.", evidence: [a.text.slice(0, 200)] }));
      else problems.push(...checkSchema(await readSchemaInput(c.project, c.inputs.schema), a.json).problems!);
    }
    const files = [];
    if (c.inputs.save_as?.trim()) {
      const name = c.inputs.save_as.trim(), file = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "request"}.bru`, folder = join(c.project, "api-collection");
      await mkdir(folder, { recursive: true });
      if (!existsSync(join(folder, "bruno.json"))) await writeFile(join(folder, "bruno.json"), `${JSON.stringify({ version: "1", name: "API", type: "collection" }, null, 2)}\n`);
      // Keys belong in an environment, not in a file that goes to Git.
      const headers = Object.fromEntries(Object.entries(readHeaders(c.inputs.headers)).map(([k, v]) => [k, /authorization|key|token|cookie/i.test(k) ? `{{${k.toLowerCase().replace(/\W+/g, "_")}}}` : v]));
      await writeFile(join(folder, file), brunoFile(name, method, url.href, headers, c.inputs.body?.trim() ?? ""), { flag: "wx" }).catch((e: NodeJS.ErrnoException) => { throw e.code === "EEXIST" ? new ToolError(`api-collection/${file} already exists`) : e; });
      files.push(`Saved as api-collection/${file}`);
    }
    const checked = c.inputs.expect_status || c.inputs.schema?.trim();
    return {
      outcome: problems.length ? "failed" : checked ? "passed" : "info", summary: `${method} ${url.pathname} answered ${a.status} in ${a.ms} ms${files.length ? `. ${files[0]}` : ""}`, problems,
      metrics: [{ name: "Time", value: a.ms, unit: "ms", limit: null, ok: null }, { name: "Size", value: a.text.length, unit: "bytes", limit: null, ok: null }],
      tables: [table("Headers", ["Name", "Value"], a.headers.map(([k, v]) => [k, /cookie|token/i.test(k) ? "[hidden]" : v]))], text: a.json === undefined ? a.text : JSON.stringify(a.json, null, 2), values: { status: a.status, ...pathValues(a.json) },
    };
  },
};

interface BruResult { test?: { filename?: string }; request?: { method?: string; url?: string }; response?: { status?: number | string; responseTime?: number }; error?: string | null; assertionResults?: { lhsExpr: string; rhsExpr: string; status: string; error?: string }[]; testResults?: { description: string; status: string; error?: string }[] }
const collection: Tool = {
  id: "bruno-collection", number: 8, name: "Bruno collection", group: "api", kind: "inside", docs: "https://docs.usebruno.com/bru-cli/overview", what: "Runs all requests, assertions and tests of a saved Bruno collection",
  needs: { type: "npm", packages: { "@usebruno/cli": "4.4.0" } },
  fields: [field("folder", "Collection folder", { required: true, default: "api-collection", help: "The folder that contains bruno.json" }), field("environment", "Environment")],
  async run(c) {
    const folder = await insideProject(c.project, c.inputs.folder, "Folder"), out = join(c.folder, "bruno.json");
    if (!existsSync(join(folder, "bruno.json")) && !existsSync(join(folder, "opencollection.yml"))) throw new ToolError(`${c.inputs.folder} is not a Bruno collection. It has no bruno.json`);
    if (c.inputs.environment && !/^[\w .-]+$/.test(c.inputs.environment)) throw new ToolError("The environment has a name that cannot be used");
    c.say("Running the collection");
    const { output } = await execute(["node", c.npm("@usebruno/cli", "bin/bru.js"), "run", "--reporter-json", out, ...(c.inputs.environment ? ["--env", c.inputs.environment] : [])], folder, 300);
    const raw = await readJson(out).catch(() => { throw new ToolError(`Bruno gave no result. ${output.trim().slice(-400)}`); }) as { results?: BruResult[] } | { results?: BruResult[] }[];
    const results = (Array.isArray(raw) ? raw : [raw]).flatMap((r) => r.results ?? []);
    const name = (r: BruResult) => (r.test?.filename ?? "request").split(/[\\/]/).at(-1)!;
    const checks = results.flatMap((r) => [...(r.assertionResults ?? []).map((a) => ({ r, name: `${a.lhsExpr} ${a.rhsExpr}`, ok: a.status === "pass", error: a.error })), ...(r.testResults ?? []).map((t) => ({ r, name: t.description, ok: t.status === "pass", error: t.error })), ...(r.error ? [{ r, name: "request", ok: false, error: r.error }] : [])]);
    const failed = checks.filter((x) => !x.ok);
    return {
      outcome: failed.length ? "failed" : checks.length ? "passed" : "info", summary: `${plural(results.length, "request")}, ${checks.length - failed.length} of ${plural(checks.length, "check")} passed`,
      problems: failed.map((f) => problem({ title: `${name(f.r)}: ${f.name} fails`, why: "The API does not do what the collection expects.", fix: "Compare the answer with the assertion and correct the one that is wrong.", evidence: [f.error ?? `status ${f.r.response?.status}`] })),
      tables: [table("Requests", ["Request", "Method", "Address", "Status", "Time (ms)"], results.map((r) => [name(r), r.request?.method, r.request?.url, r.response?.status, r.response?.responseTime]))],
    };
  },
};

const ajv: Tool = {
  id: "ajv", number: 9, name: "JSON form check (Ajv)", group: "api", kind: "inside", docs: "https://ajv.js.org", what: "Checks that JSON has the agreed fields and types",
  fields: [field("data", "JSON or address", { type: "textarea", required: true, help: "Paste JSON, or give an address that answers with JSON" }), field("schema", "JSON Schema", { type: "textarea", required: true, help: "A schema, or the path of a schema file in the project" })],
  async run(c) {
    const text = c.inputs.data!.trim();
    let data: unknown;
    if (/^https?:\/\//i.test(text)) { const a = await send(address(text)); if (a.json === undefined) throw new ToolError(`The address answered ${a.status} without JSON`); data = a.json; }
    else try { data = JSON.parse(text); } catch (e) { throw new ToolError(`This is not valid JSON: ${(e as Error).message}`); }
    const { ok, problems } = checkSchema(await readSchemaInput(c.project, c.inputs.schema!), data, "The data");
    return { outcome: ok ? "passed" : "failed", summary: ok ? "The data has the agreed form" : `${plural(problems!.length, "difference")} from the agreed form`, problems: problems!, values: pathValues(data) };
  },
};

const prism: Tool = {
  id: "prism", number: 10, name: "API from a description (Prism)", group: "api", kind: "inside", serves: true, docs: "https://docs.stoplight.io/docs/prism", what: "Starts a pretend API from an OpenAPI file, so the page can be built before the server exists",
  needs: { type: "npm", packages: { "@stoplight/prism-cli": "5.16.0" } },
  fields: [field("file", "OpenAPI file", { required: true, default: "openapi.json" }), field("dynamic", "Invent new values for each answer", { type: "checkbox" })],
  async run(c) {
    const file = await insideProject(c.project, c.inputs.file, "OpenAPI file");
    const url = await c.serve(["node", c.npm("@stoplight/prism-cli", "dist/index.js"), "mock", "-h", "127.0.0.1", "-p", "{port}", ...(c.inputs.dynamic === "true" ? ["-d"] : []), file], "http://127.0.0.1:{port}");
    return { outcome: "info", url, summary: `The pretend API answers at ${url}` };
  },
};

const SCENARIOS: Record<string, string> = {
  "Empty list": "http.{method}(address, () => HttpResponse.json([]))",
  "Server error": 'http.{method}(address, () => HttpResponse.json({ message: "Something went wrong" }, { status: 500 }))',
  "Slow answer": "http.{method}(address, async () => { await delay(5000); return passthrough(); })",
  "No connection": "http.{method}(address, () => HttpResponse.error())",
  "Not signed in": 'http.{method}(address, () => HttpResponse.json({ message: "Sign in first" }, { status: 401 }))',
};
const msw: Tool = {
  id: "msw", number: 11, name: "Difficult answers for page tests (MSW)", group: "api", kind: "inside", docs: "https://mswjs.io/docs", what: "Writes a handler that lets your page tests meet an error, an empty list or a slow answer, and proves that it works",
  needs: { type: "npm", packages: { msw: "3.0.13" } },
  fields: [field("scenario", "Situation", { type: "select", options: Object.keys(SCENARIOS), default: "Server error" }), field("method", "Method", { type: "select", options: METHODS.slice(0, 5), default: "GET" }), field("url", "Address", { required: true, default: "http://localhost:3000/api/orders" }), field("file", "Save as", { help: "New file in the project, such as tests/mocks/orders-error.js. Leave empty to only see it" })],
  async run(c) {
    const url = address(c.inputs.url), scenario = SCENARIOS[c.inputs.scenario!], method = (c.inputs.method || "GET").toLowerCase();
    if (!scenario) throw new ToolError("Choose one of the situations");
    const names = ["http", ...["HttpResponse", "delay", "passthrough"].filter((n) => scenario.includes(n))];
    const code = `// ${c.inputs.scenario} for ${method.toUpperCase()} ${url.href}\n// In a test: import { setupServer } from "msw/node"; const server = setupServer(...handlers);\nimport { ${names.join(", ")} } from "msw";\n\nconst address = ${JSON.stringify(url.href)};\nexport const handlers = [\n  ${scenario.replace("{method}", method)},\n];\n`;
    // The handler is used once here, so that nobody saves one that does nothing.
    const root = join(c.npm("msw"), "..", "..");
    await writeFile(join(root, "handler.mjs"), code);
    await writeFile(join(root, "prove.mjs"), `import { setupServer } from "msw/node"; import { handlers } from "./handler.mjs"; import http from "node:http";
const s = setupServer(...handlers); s.listen({ onUnhandledRequest: "error" }); const t = performance.now(); let r;
try { const a = await fetch(${JSON.stringify(url.href)}, { method: ${JSON.stringify(method.toUpperCase())}, signal: AbortSignal.timeout(1500) }); r = { status: a.status, body: await a.text() }; } catch (e) { r = { error: e.name }; }
console.log("RESULT" + JSON.stringify({ ...r, ms: Math.round(performance.now() - t) })); s.close(); process.exit(0);`);
    const { output } = await execute(["node", join(root, "prove.mjs")], root, 30);
    const seen = JSON.parse(/RESULT(.+)/.exec(output)?.[1] ?? "null") as { status?: number; body?: string; error?: string; ms: number } | null;
    if (!seen) throw new ToolError(`The handler did not start: ${output.trim().slice(0, 300)}`);
    let saved = "";
    if (c.inputs.file?.trim()) {
      const path = join(c.project, c.inputs.file.trim()), rel = relative(c.project, path);
      if (rel.startsWith("..") || !/\.[cm]?[jt]s$/.test(path)) throw new ToolError("Save it as a .js or .ts file inside the project");
      await mkdir(join(path, ".."), { recursive: true });
      await insideProject(c.project, relative(c.project, join(path, "..")) || ".", "Folder");
      await writeFile(path, code, { flag: "wx" }).catch((e: NodeJS.ErrnoException) => { throw e.code === "EEXIST" ? new ToolError(`${rel} already exists`) : e; });
      saved = `. Saved as ${rel.split(sep).join("/")}`;
    }
    return { outcome: "passed", summary: `The page test gets: ${seen.status ? `status ${seen.status}` : seen.error === "TimeoutError" ? "no answer for 5 seconds" : "a broken connection"}${saved}`, text: code, tables: [objects("What a request received", [seen as unknown as Record<string, unknown>])] };
  },
};

const wiremock: Tool = {
  id: "wiremock", number: 12, name: "Pretend service with faults (WireMock)", group: "api", kind: "inside", serves: true, docs: "https://wiremock.org/docs/", what: "Stands in for another company's service and answers late, wrongly or not at all",
  needs: { type: "npm", packages: { wiremock: "3.13.3" } },
  fields: [field("method", "Method", { type: "select", options: [...METHODS, "ANY"], default: "POST" }), field("path", "Path", { required: true, default: "/payments" }), field("status", "Status", { type: "number", default: "200" }), field("body", "Answer", { type: "textarea", default: '{"ok":true}' }), field("delay", "Delay in ms", { type: "number", default: "0" }), field("fault", "Fault", { type: "select", options: ["none", "CONNECTION_RESET_BY_PEER", "EMPTY_RESPONSE", "MALFORMED_RESPONSE_CHUNK"], default: "none" })],
  async run(c) {
    if (!c.inputs.path?.startsWith("/")) throw new ToolError("The path begins with /");
    const { findProgram } = await import("../install.ts");
    const java = findProgram(["java"]);
    if (!java) throw new ToolError("WireMock needs Java 11 or newer. Install it from adoptium.net, then restart Mtool");
    await mkdir(join(c.folder, "mappings"), { recursive: true });
    const fault = c.inputs.fault && c.inputs.fault !== "none";
    await writeFile(join(c.folder, "mappings", "stub.json"), JSON.stringify({ request: { method: c.inputs.method, urlPath: c.inputs.path }, response: fault ? { fault: c.inputs.fault } : { status: Number(c.inputs.status) || 200, body: c.inputs.body ?? "", headers: { "Content-Type": /^[[{]/.test(c.inputs.body?.trim() ?? "") ? "application/json" : "text/plain", "Access-Control-Allow-Origin": "*" }, fixedDelayMilliseconds: Number(c.inputs.delay) || 0 } }));
    const base = c.npm("wiremock"), jar = (await import("node:fs/promises")).readdir(join(base, "build")).catch(() => (import("node:fs/promises")).then((f) => f.readdir(base)));
    const file = (await jar).find((n) => n.endsWith(".jar"));
    if (!file) throw new ToolError("The WireMock package has no program file");
    const url = await c.serve([java, "-jar", existsSync(join(base, "build", file)) ? join(base, "build", file) : join(base, file), "--port", "{port}", "--bind-address", "127.0.0.1", "--root-dir", c.folder, "--disable-banner"], "http://127.0.0.1:{port}", { ready: "/__admin/mappings" });
    return { outcome: "info", url, summary: `${c.inputs.method} ${url}${c.inputs.path} answers with ${fault ? c.inputs.fault!.toLowerCase().replaceAll("_", " ") : `status ${c.inputs.status || 200}${Number(c.inputs.delay) ? ` after ${c.inputs.delay} ms` : ""}`}` };
  },
};

const microcks: Tool = {
  id: "microcks", number: 13, name: "Contract test (Microcks)", group: "api", kind: "service", docs: "https://microcks.io/documentation/references/apis/open-api/", what: "Lets your team's Microcks server check that an API keeps its contract",
  fields: [field("server", "Microcks address", { required: true, default: "http://localhost:8585" }), field("service", "API and version", { required: true, help: "Such as Orders API:1.0.0" }), field("endpoint", "Address of the API to test", { required: true, help: "As the Microcks server sees it" }), field("runner", "Kind of test", { type: "select", options: ["OPEN_API_SCHEMA", "POSTMAN", "SOAP_HTTP", "GRPC_PROTOBUF", "GRAPHQL_SCHEMA", "ASYNC_API_SCHEMA"], default: "OPEN_API_SCHEMA" }), field("token", "Token", { type: "secret" })],
  async run(c) {
    const base = address(c.inputs.server, "Microcks address"), auth: Record<string, string> = c.inputs.token ? { Authorization: `Bearer ${c.inputs.token}` } : {};
    const start = await service("Microcks", new URL("/api/tests", base), auth, { method: "POST", body: { serviceId: c.inputs.service, testEndpoint: c.inputs.endpoint, runnerType: c.inputs.runner, timeout: 20_000 } }) as { id: string };
    let r: { inProgress: boolean; success: boolean; testCaseResults?: { operationName: string; success: boolean; elapsedTime: number; testStepResults?: { requestName?: string; message?: string; success: boolean }[] }[] };
    for (const end = Date.now() + 60_000; ;) {
      r = await service("Microcks", new URL(`/api/tests/${encodeURIComponent(start.id)}`, base), auth) as typeof r;
      if (!r.inProgress || Date.now() > end) break;
      c.say("Microcks is testing"); await new Promise((x) => setTimeout(x, 700));
    }
    if (r.inProgress) throw new ToolError("Microcks did not finish within 60 seconds");
    const cases = r.testCaseResults ?? [], tested = cases.filter((x) => x.testStepResults?.length), broken = tested.filter((x) => !x.success), empty = cases.filter((x) => !x.testStepResults?.length);
    return { outcome: broken.length ? "failed" : tested.length ? "passed" : "info", summary: `${tested.length - broken.length} of ${plural(tested.length, "tested operation")} keep the contract${empty.length ? `. ${empty.length} could not be tested` : ""}`, tables: [table("Operations", ["Operation", "Result", "Time (ms)"], cases.map((x) => [x.operationName, empty.includes(x) ? "no example" : x.success ? "kept" : "broken", x.elapsedTime]))], problems: [
      ...broken.map((x) => problem({ title: `${x.operationName} breaks the contract`, why: "Programs that rely on the agreed API can fail.", fix: "Correct the answer of this operation, or publish a new version of the contract.", evidence: x.testStepResults!.filter((s) => !s.success).map((s) => `${s.requestName ?? ""}: ${s.message ?? ""}`.slice(0, 400)).slice(0, 5) })),
      ...empty.map((x) => problem({ severity: "note", title: `${x.operationName} was not tested`, why: "Microcks needs an example with the same name for the request and the answer.", fix: "Add such an example to the OpenAPI file." })),
    ] };
  },
};

/** Reads the parts of a JUnit file that every test runner writes. */
export function readJunit(xml: string): { name: string; group: string; seconds: number; failure: string | null; skipped: boolean }[] {
  const plain = (t: string) => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  return [...xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)].map(([, attributes, inner = ""]) => {
    const get = (n: string) => plain(new RegExp(`\\b${n}="([^"]*)"`).exec(attributes!)?.[1] ?? "");
    const fails = [...inner.matchAll(/<(?:failure|error)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:failure|error)>)/g)].map(([, a, t = ""]) => plain(`${/message="([^"]*)"/.exec(a!)?.[1] ?? ""}\n${t}`).trim());
    return { name: get("name"), group: get("classname"), seconds: Number(get("time")) || 0, failure: fails.length ? fails.join("\n\n") : null, skipped: /<skipped/.test(inner) };
  });
}

const schemathesis: Tool = {
  id: "schemathesis", number: 14, name: "Unexpected requests (Schemathesis)", group: "api", kind: "inside", docs: "https://schemathesis.readthedocs.io", what: "Invents many valid and strange requests from your OpenAPI file and looks for crashes and broken promises",
  needs: { type: "python", packages: { schemathesis: "4.36.5" } },
  fields: [field("schema", "OpenAPI file or address", { required: true, default: "openapi.json" }), field("url", "Address of the API", { required: true, default: "http://localhost:3000" }), field("examples", "Requests for each operation", { type: "number", default: "20" }), OWN],
  async run(c) {
    const url = address(c.inputs.url); permitted(url, c.inputs.own);
    const schema = /^https?:/i.test(c.inputs.schema!) ? address(c.inputs.schema).href : await insideProject(c.project, c.inputs.schema, "OpenAPI file"), report = join(c.folder, "junit.xml");
    c.say("Sending invented requests");
    const n = Math.min(500, Math.max(1, Number(c.inputs.examples) || 20));
    const { output, late } = await execute([c.python, "-c", "from schemathesis.cli import schemathesis; schemathesis()", "run", schema, "--url", url.href.replace(/\/$/, ""), "--max-examples", String(n), "--report", "junit", "--report-junit-path", report, "--no-color"], c.folder, 600, { PYTHONIOENCODING: "utf-8" });
    const cases = readJunit(await readFile(report, "utf8").catch(() => { throw new ToolError(late ? "The test took longer than 10 minutes" : `Schemathesis gave no result. ${output.trim().slice(-500)}`); }));
    const failed = cases.filter((x) => x.failure), kinds = (t: string) => [...new Set([...t.matchAll(/^\s*- (?:ST\d+ )?(.+)$/gm)].map((m) => m[1]!.trim()))];
    // An answer such as 401 that the description forgets is an unfinished document. It must not hide a crash.
    const forgets = (x: (typeof failed)[number]) => { const k = kinds(x.failure!); return k.length > 0 && k.every((t) => /undocumented (status code|http status)|unsupported method|schema-valid request rejected/i.test(t)) && !/Received: 5\d\d/.test(x.failure!); };
    const papers = failed.filter(forgets), real = failed.filter((x) => !forgets(x));
    const answers = (x: (typeof failed)[number]) => [...new Set([...x.failure!.matchAll(/Received: (\d{3})|\[(\d{3})\]/g)].map((m) => m[1] ?? m[2]))].join(" and ");
    return {
      outcome: real.length ? "failed" : "passed", summary: `${plural(cases.length, "operation")} tested, ${real.length} with failures${papers.length ? `, ${papers.length} with an unfinished description` : ""}`, text: output.slice(-6000), files: ["junit.xml"],
      tables: [table("Operations", ["Operation", "Result"], cases.map((x) => [x.name, x.failure ? (forgets(x) ? "held, description unfinished" : "fails") : x.skipped ? "skipped" : "held"]))],
      problems: [...real.map((x) => { const curl = /curl [^\n]+/.exec(x.failure!)?.[0], what = kinds(x.failure!)[0] ?? "fails", crash = /server error/i.test(x.failure!); return problem({ severity: crash ? "problem" : "warning", title: `${x.name}: ${what.slice(0, 160)}`, why: crash ? "A user or another program can send the same request, and the server crashes." : "The answer and the API description do not say the same.", fix: crash ? "Check this input before you use it, and answer with status 400 instead of a crash." : "Make the answer and the OpenAPI file say the same.", evidence: [...(curl ? [`Repeat it: ${curl}`] : []), x.failure!.slice(0, 700)] }); }),
        ...(papers.length ? [problem({ severity: "note", title: `The API description leaves out answers of ${plural(papers.length, "operation")}`, why: "Programs that are made from this description do not expect these answers.", fix: "Name them in the description, in FastAPI with responses={401: {\"description\": \"Sign in first\"}}.", evidence: papers.slice(0, 15).map((x) => `${x.name}: ${answers(x)}`) })] : [])],
    };
  },
};

const k6: Tool = {
  id: "k6", number: 15, name: "Many visitors at once (k6)", group: "api", kind: "program", docs: "https://grafana.com/docs/k6/", what: "Lets many pretend visitors use an address and measures time and errors",
  needs: { type: "program", names: ["k6"], hint: "Install k6 from grafana.com/docs/k6 (Windows: winget install k6 --source winget), then restart Mtool" },
  fields: [field("method", "Method", { type: "select", options: METHODS.slice(0, 5), default: "GET" }), URL_FIELD, field("body", "Body (JSON)", { type: "textarea" }), field("visitors", "Visitors at once", { type: "number", default: "10" }), field("seconds", "Seconds", { type: "number", default: "10" }), field("limit", "95 % must answer within (ms)", { type: "number", default: "500" }), OWN],
  async run(c) {
    const url = address(c.inputs.url); permitted(url, c.inputs.own);
    const number = (name: string, low: number, high: number, normal: number) => Math.min(high, Math.max(low, Number(c.inputs[name]) || normal));
    const visitors = number("visitors", 1, 500, 10), seconds = number("seconds", 1, 600, 10), limit = number("limit", 1, 600_000, 500), out = join(c.folder, "k6.json");
    await writeFile(join(c.folder, "script.js"), `import http from "k6/http";\nimport { sleep } from "k6";\nexport const options = { vus: ${visitors}, duration: "${seconds}s", thresholds: { http_req_duration: ["p(95)<${limit}"], http_req_failed: ["rate<0.01"] } };\nexport default function () {\n  http.request(${JSON.stringify(c.inputs.method || "GET")}, ${JSON.stringify(url.href)}, ${c.inputs.body?.trim() ? JSON.stringify(c.inputs.body) : "null"}, { headers: { "Content-Type": "application/json" } });\n  sleep(0.2);\n}\n`);
    c.say(`${plural(visitors, "visitor")} for ${seconds} seconds`);
    const { output } = await execute([c.program("k6"), "run", "--quiet", "--summary-export", out, join(c.folder, "script.js")], c.folder, seconds + 90);
    const m = ((await readJson(out).catch(() => { throw new ToolError(`k6 gave no result. ${output.trim().slice(-400)}`); })) as { metrics: Record<string, Record<string, number>> }).metrics;
    const p95 = m.http_req_duration?.["p(95)"] ?? 0, errors = (m.http_req_failed?.value ?? 0) * 100;
    const problems = [
      ...(p95 >= limit ? [problem({ area: "reliability", title: `Under load, 5 % of the answers take longer than ${Math.round(p95)} ms`, why: `The limit is ${limit} ms. Visitors wait when many come at once.`, fix: "Find the slow part with the Jaeger or database tool. A missing index is the most common cause." })] : []),
      ...(errors >= 1 ? [problem({ area: "reliability", title: `${errors.toFixed(1)} % of the requests fail under load`, why: "Visitors see errors when many come at once.", fix: "Look at the app's log for this time. Often the database allows too few connections." })] : []),
    ];
    return { outcome: problems.length ? "failed" : "passed", summary: `${m.http_reqs?.count ?? 0} requests, 95 % within ${Math.round(p95)} ms, ${errors.toFixed(1)} % errors`, problems, files: ["script.js"], metrics: [{ name: "95 % within", value: Math.round(p95), unit: "ms", limit, ok: p95 < limit }, { name: "Errors", value: Number(errors.toFixed(2)), unit: "%", limit: 1, ok: errors < 1 }, { name: "Requests each second", value: Number((m.http_reqs?.rate ?? 0).toFixed(1)), unit: "", limit: null, ok: null }] };
  },
};

export const apiTools: Tool[] = [bruno, collection, ajv, prism, msw, wiremock, microcks, schemathesis, k6];
