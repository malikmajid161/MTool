import http from "node:http";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { placeAt, readSource, type SourceFile } from "../../health/source.ts";
import { findProgram } from "../install.ts";
import { address, field, objects, plural, problem, table, ToolError, type Tool } from "../types.ts";
import { send, service } from "./http.ts";

const TOKEN = (help: string) => field("token", "Token", { type: "secret", required: true, help });
const MINUTES = field("minutes", "Last minutes", { type: "number", default: "60" });
const minutes = (t: string | undefined) => Math.min(60 * 24 * 30, Math.max(1, Number(t) || 60));

/** Paths in a report often begin at the folder of the server, so the end of the path decides. */
function placeOf(files: SourceFile[], path: string, line: number) {
  const parts = path.replace(/^\w+:\/\/\/?/, "").replaceAll("\\", "/").split("/").filter((p) => p && p !== "." && p !== "~");
  for (let i = 0; i < parts.length; i++) { const end = parts.slice(i).join("/"), hit = files.filter((f) => f.file === end || (parts.length - i > 1 && f.file.endsWith(`/${end}`))); if (hit.length === 1) return placeAt(files, hit[0]!.file, line); }
  return null;
}

interface SentryFrame { filename?: string; absPath?: string; lineNo?: number; function?: string; inApp?: boolean }
interface SentryIssue { id: string; title: string; culprit: string; count: string; userCount: number; lastSeen: string; permalink: string; level: string }
const sentry: Tool = {
  id: "sentry", number: 22, name: "Errors of real visitors (Sentry)", group: "logs", kind: "service", docs: "https://docs.sentry.io/api/", what: "Reads the open errors of your Sentry project and finds the line in your code",
  fields: [field("server", "Sentry address", { required: true, default: "https://sentry.io" }), field("organization", "Organization", { required: true }), field("project", "Project", { required: true }), TOKEN("Made in Sentry with the right event:read"), field("search", "Search", { default: "is:unresolved" })],
  async run(c) {
    const base = address(c.inputs.server, "Sentry address"), auth = { Authorization: `Bearer ${c.inputs.token}` }, org = encodeURIComponent(c.inputs.organization!);
    const list = new URL(`/api/0/organizations/${org}/issues/`, base);
    if (!/^[\w-]+$/.test(c.inputs.project!)) throw new ToolError("The project is the short name in the address of Sentry, such as my-shop");
    list.searchParams.set("query", `project:${c.inputs.project} ${c.inputs.search || "is:unresolved"}`); list.searchParams.set("statsPeriod", "14d");
    const issues = (await service("Sentry", list, auth)) as SentryIssue[], files = await readSource(c.project), problems = [];
    for (const issue of issues.slice(0, 10)) {
      c.say(`Reading ${issue.title.slice(0, 80)}`);
      const event = (await service("Sentry", new URL(`/api/0/organizations/${org}/issues/${encodeURIComponent(issue.id)}/events/latest/`, base), auth).catch(() => null)) as { entries?: { type: string; data?: { values?: { stacktrace?: { frames?: SentryFrame[] } }[] } }[] } | null;
      const frames = (event?.entries ?? []).filter((e) => e.type === "exception").flatMap((e) => e.data?.values ?? []).flatMap((v) => v.stacktrace?.frames ?? []);
      // Sentry lists the oldest call first.
      const places = frames.toReversed().flatMap((f) => { const at = f.lineNo && (f.filename ?? f.absPath) ? placeOf(files, (f.filename ?? f.absPath)!, f.lineNo) : null; return at ? [at] : []; });
      problems.push(problem({ area: "reliability", severity: issue.level === "warning" || issue.level === "info" ? "warning" : "problem", title: issue.title, why: `Happened ${issue.count} times to ${plural(issue.userCount, "visitor")}, last ${issue.lastSeen}.`, fix: places.length ? "Start at this line. Build the failing case with Mtool's investigation, then fix it." : "No line of this project is in the report. Check whether the code changed, or whether source maps are missing.", place: places[0] ?? null, more_places: places.slice(1, 4).map(({ file, line }) => ({ file, line })), evidence: [issue.culprit, issue.permalink, ...frames.toReversed().slice(0, 4).map((f) => `${f.function ?? "?"} at ${f.filename}:${f.lineNo}`)].filter(Boolean) }));
    }
    return { outcome: issues.length ? "failed" : "passed", summary: issues.length ? `${plural(issues.length, "open error")}` : "No open errors", problems, tables: [table("Errors", ["Error", "Times", "Visitors", "Last seen"], issues.map((i) => [i.title, Number(i.count), i.userCount, i.lastSeen]))] };
  },
};

interface OtlpValue { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean }
interface OtlpSpan { traceId: string; spanId: string; parentSpanId?: string; name: string; startTimeUnixNano: string; endTimeUnixNano: string; status?: { code?: number | string; message?: string }; attributes?: { key: string; value: OtlpValue }[] }
interface OtlpBody { resourceSpans?: { resource?: { attributes?: { key: string; value: OtlpValue }[] }; scopeSpans?: { spans?: OtlpSpan[] }[] }[]; resourceLogs?: { scopeLogs?: { logRecords?: { severityText?: string; body?: OtlpValue; traceId?: string }[] }[] }[] }
const textOf = (v?: OtlpValue) => v?.stringValue ?? v?.intValue ?? v?.doubleValue ?? v?.boolValue ?? null;
export interface Span { trace: string; id: string; parent: string; service: string; name: string; ms: number; start: number; failed: boolean; message: string }
export function readSpans(body: OtlpBody): Span[] {
  return (body.resourceSpans ?? []).flatMap((r) => { const name = String(textOf(r.resource?.attributes?.find((a) => a.key === "service.name")?.value) ?? "unknown"); return (r.scopeSpans ?? []).flatMap((s) => s.spans ?? []).map((s) => ({ trace: s.traceId, id: s.spanId, parent: s.parentSpanId ?? "", service: name, name: s.name, start: Number(BigInt(s.startTimeUnixNano) / 1000n) / 1000, ms: Number(BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano)) / 1e6, failed: s.status?.code === 2 || s.status?.code === "STATUS_CODE_ERROR", message: s.status?.message ?? "" })); });
}
const escape = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`);
const received = new Map<string, { spans: Span[]; logs: { level: string; text: string; trace: string }[] }>();

const collector: Tool = {
  id: "opentelemetry", number: 23, name: "Follow a request (OpenTelemetry)", group: "logs", kind: "inside", serves: true, docs: "https://opentelemetry.io/docs/languages/js/getting-started/nodejs/", what: "Receives what your app reports about each request, and shows the time of every part. Uses the OpenTelemetry Collector when it is installed",
  fields: [field("port", "Port", { type: "number", default: "4318", help: "4318 is the usual port. Your app needs no other setting then" })],
  async run(c) {
    const port = Number(c.inputs.port) || 4318, seen = { spans: [] as Span[], logs: [] as { level: string; text: string; trace: string }[] }, program = findProgram(["otelcol", "otelcol-contrib"]);
    const server = http.createServer((req, res) => {
      const done = (status: number, body: string, type = "application/json") => { res.writeHead(status, { "Content-Type": type, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type" }); res.end(body); };
      if (req.method === "OPTIONS") return done(204, "");
      if (req.method === "POST") {
        const chunks: Buffer[] = []; let size = 0;
        req.on("data", (d: Buffer) => { size += d.length; if (size > 20_000_000) req.destroy(); else chunks.push(d); }).on("end", async () => {
          if (!/json/.test(req.headers["content-type"] ?? "")) return done(415, JSON.stringify({ message: "Set OTEL_EXPORTER_OTLP_PROTOCOL=http/json" }));
          try {
            const raw = Buffer.concat(chunks), body = JSON.parse(String(req.headers["content-encoding"] === "gzip" ? (await import("node:zlib")).gunzipSync(raw, { maxOutputLength: 100_000_000 }) : raw)) as OtlpBody;
            seen.spans.push(...readSpans(body)); seen.spans.splice(0, seen.spans.length - 5000);
            seen.logs.push(...(body.resourceLogs ?? []).flatMap((r) => r.scopeLogs ?? []).flatMap((s) => s.logRecords ?? []).map((l) => ({ level: l.severityText ?? "", text: String(textOf(l.body) ?? ""), trace: l.traceId ?? "" }))); seen.logs.splice(0, seen.logs.length - 5000);
            done(200, "{}");
          } catch (e) { done(400, JSON.stringify({ message: (e as Error).message })); }
        });
        return;
      }
      if (req.url === "/data.json") return done(200, JSON.stringify(seen));
      const roots = seen.spans.filter((s) => !s.parent).slice(-100).reverse();
      done(200, `<!doctype html><meta charset="utf-8"><title>Requests</title><style>body{font:15px system-ui;margin:2rem;max-width:70rem}li{margin:.2rem 0}.bad{color:#b3261e}</style><h1>${roots.length} requests</h1><p>Reload this page after you use your app.</p>${roots.map((r) => { const list = (p: Span): string => `<li class="${p.failed ? "bad" : ""}">${escape(p.service)}: ${escape(p.name)}, ${p.ms.toFixed(1)} ms ${escape(p.message)}<ul>${seen.spans.filter((s) => s.trace === p.trace && s.parent === p.id).map(list).join("")}</ul></li>`; return `<ul>${list(r)}</ul>`; }).join("")}`, "text/html; charset=utf-8");
    });
    const open = (p: number) => new Promise<number>((ok, no) => server.once("error", (e: NodeJS.ErrnoException) => no(e.code === "EADDRINUSE" ? new ToolError(`Port ${p} is already used. Choose another one`) : e)).listen(p, "127.0.0.1", () => ok((server.address() as { port: number }).port)));
    const inner = await open(program ? 0 : port), own = `http://127.0.0.1:${inner}`;
    received.set(own, seen);
    c.onStop(() => { received.delete(own); server.close(); server.closeAllConnections(); });
    if (program) {
      await writeFile(join(c.folder, "collector.yaml"), `receivers:\n  otlp:\n    protocols:\n      http:\n        endpoint: 127.0.0.1:${port}\nexporters:\n  otlphttp:\n    endpoint: ${own}\n    encoding: json\nservice:\n  telemetry:\n    metrics:\n      level: none\n  pipelines:\n    traces: { receivers: [otlp], exporters: [otlphttp] }\n    logs: { receivers: [otlp], exporters: [otlphttp] }\n`);
      await c.serve([program, "--config", join(c.folder, "collector.yaml")], "", { seconds: 3 });
    }
    return { outcome: "info", url: own, summary: `Waiting for your app on port ${port}`, text: `Start your app with these settings:\n\nOTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${port}\n${program ? "" : "OTEL_EXPORTER_OTLP_PROTOCOL=http/json\n"}OTEL_SERVICE_NAME=my-app\nNODE_OPTIONS=--require @opentelemetry/auto-instrumentations-node/register\n\nInstall once in your project: npm i @opentelemetry/api @opentelemetry/auto-instrumentations-node` };
  },
};
const requests: Tool = {
  id: "opentelemetry-requests", number: 23, name: "Received requests (OpenTelemetry)", group: "logs", kind: "inside", docs: "https://opentelemetry.io/docs/concepts/signals/traces/", what: "Shows failed and slow parts of the requests that the receiver has got",
  fields: [field("slow", "Slow from (ms)", { type: "number", default: "500" })],
  async run(c) {
    const all = [...received.values()], spans = all.flatMap((x) => x.spans), slow = Number(c.inputs.slow) || 500;
    if (!all.length) throw new ToolError('Start "Follow a request (OpenTelemetry)" first');
    const own = (s: Span) => s.ms - spans.filter((x) => x.trace === s.trace && x.parent === s.id).reduce((n, x) => n + x.ms, 0);
    const slowest = spans.filter((s) => own(s) >= slow), failed = spans.filter((s) => s.failed);
    return { outcome: !spans.length ? "info" : failed.length || slowest.length ? "failed" : "passed", summary: spans.length ? `${plural(new Set(spans.map((s) => s.trace)).size, "request")}, ${failed.length} failed parts, ${slowest.length} slow parts` : "Nothing has arrived yet. Use your app, then try again", tables: [table("Parts", ["Program", "Part", "Time (ms)", "Result"], spans.toSorted((a, b) => a.start - b.start).map((s) => [s.service, s.name, Number(s.ms.toFixed(1)), s.failed ? "failed" : "ok"])), objects("Messages", all.flatMap((x) => x.logs))],
      problems: [...failed.map((s) => problem({ area: "reliability", title: `${s.name} in ${s.service} failed`, why: "The request could not do its work.", fix: "Read the message and look at this part of the program.", evidence: [s.message, `Request ${s.trace}`].filter(Boolean) })), ...slowest.map((s) => problem({ area: "reliability", severity: "warning", title: `${s.name} in ${s.service} takes ${Math.round(own(s))} ms by itself`, why: "The visitor waits for this part.", fix: /select|query|pg|mysql/i.test(s.name) ? "Look at the query plan with the database tool: EXPLAIN SELECT …" : "Measure this function, or do the work later.", evidence: [`Request ${s.trace}`] }))].slice(0, 50) };
  },
};

const loki: Tool = {
  id: "loki", number: 24, name: "Search messages (Loki)", group: "logs", kind: "service", docs: "https://grafana.com/docs/loki/latest/reference/loki-http-api/", what: "Searches the log messages of all your programs in one place",
  fields: [field("server", "Loki address", { required: true, default: "http://localhost:3100" }), field("query", "Search (LogQL)", { required: true, default: '{job=~".+"} |= "error"' }), MINUTES, field("token", "Token", { type: "secret" }), field("tenant", "Tenant", { help: "Only for a Loki with several customers" })],
  async run(c) {
    const url = new URL("/loki/api/v1/query_range", address(c.inputs.server, "Loki address")), now = Date.now();
    for (const [k, v] of Object.entries({ query: c.inputs.query!, start: `${now - minutes(c.inputs.minutes) * 60_000}000000`, end: `${now}000000`, limit: "500", direction: "backward" })) url.searchParams.set(k, v);
    const r = (await service("Loki", url, { ...(c.inputs.token && { Authorization: `Bearer ${c.inputs.token}` }), ...(c.inputs.tenant && { "X-Scope-OrgID": c.inputs.tenant }) })) as { data: { resultType: string; result: { stream?: Record<string, string>; metric?: Record<string, string>; values: [string, string][] }[] } };
    if (r.data.resultType !== "streams") return { outcome: "info", summary: plural(r.data.result.length, "series").replace("seriess", "series"), tables: [table("Numbers", ["Series", "Last value"], r.data.result.map((x) => [JSON.stringify(x.metric), x.values.at(-1)?.[1]]))] };
    const lines = r.data.result.flatMap((s) => s.values.map(([t, text]) => ({ time: new Date(Number(t.slice(0, -6))).toISOString(), from: s.stream!.service_name ?? s.stream!.app ?? s.stream!.job ?? JSON.stringify(s.stream), text }))).sort((a, b) => b.time.localeCompare(a.time));
    const files = await readSource(c.project), groups = new Map<string, typeof lines>();
    for (const l of lines.filter((x) => /\b(error|exception|fatal|panic)\b/i.test(x.text))) { const key = l.text.replace(/[0-9a-f]{8,}|\d+/gi, "#").slice(0, 160); groups.set(key, [...(groups.get(key) ?? []), l]); }
    const problems = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, 20).map((g) => { const at = /([\w./\\-]+\.(?:[cm]?[jt]sx?|py|rb|php)):(\d+)/.exec(g[0]!.text); return problem({ area: "reliability", title: g[0]!.text.slice(0, 160), why: `Written ${g.length} times by ${g[0]!.from}, last at ${g[0]!.time}.`, fix: "Find where this message is written, and follow the request that caused it.", place: at ? placeOf(files, at[1]!, Number(at[2])) : null, evidence: g.slice(0, 3).map((l) => `${l.time} ${l.text}`.slice(0, 500)) }); });
    return { outcome: problems.length ? "failed" : "info", summary: `${plural(lines.length, "message")}, ${plural(groups.size, "kind")} of error`, problems, tables: [objects("Messages", lines)] };
  },
};

const jaeger: Tool = {
  id: "jaeger", number: 25, name: "Slow and failed requests (Jaeger)", group: "logs", kind: "service", docs: "https://www.jaegertracing.io/docs/latest/architecture/apis/", what: "Shows which part of a request takes the time",
  fields: [field("server", "Jaeger address", { required: true, default: "http://localhost:16686" }), field("service", "Program", { help: "Leave empty to see the names" }), MINUTES, field("slow", "Slow from (ms)", { type: "number", default: "500" })],
  async run(c) {
    // Jaeger 2.21 removed the older addresses without "v3".
    const base = address(c.inputs.server, "Jaeger address"), names = ((await service("Jaeger", new URL("/api/v3/services", base))) as { services?: string[] }).services ?? [], program = c.inputs.service;
    if (!program) return { outcome: "info", summary: `${plural(names.length, "program")} ${names.length === 1 ? "reports" : "report"} to Jaeger`, tables: [table("Programs", ["Name"], names.map((n) => [n]))] };
    if (!names.includes(program)) throw new ToolError(`Jaeger knows no program "${program}". It knows: ${names.join(", ") || "none"}`);
    const url = new URL("/api/v3/traces", base), now = Date.now(), slow = Number(c.inputs.slow) || 500, from = new Date(now - minutes(c.inputs.minutes) * 60_000).toISOString(), to = new Date(now).toISOString();
    // Older releases write these names with "_". A release ignores the names that it does not know.
    for (const [k, v] of Object.entries({ serviceName: program, service_name: program, startTimeMin: from, start_time_min: from, startTimeMax: to, start_time_max: to, searchDepth: "100", num_traces: "100" })) url.searchParams.set(`query.${k}`, v);
    const a = await send(url, { headers: { Accept: "application/json" } });
    if (!a.ok && !(a.status === 404 && /no traces/i.test(a.text))) throw new ToolError(`Jaeger answered with status ${a.status}: ${a.text.slice(0, 200)}`);
    const spans = a.ok ? readSpans(((a.json as { result?: OtlpBody } | undefined)?.result ?? a.json ?? {}) as OtlpBody) : [], problems = [], rows = [];
    for (const trace of new Set(spans.map((s) => s.trace))) {
      const own = spans.filter((s) => s.trace === trace), root = own.find((s) => !own.some((x) => x.id === s.parent)) ?? own[0]!, bad = own.filter((s) => s.failed);
      const longest = own.map((s) => ({ s, time: s.ms - own.filter((x) => x.parent === s.id).reduce((n, x) => n + x.ms, 0) })).sort((x, y) => y.time - x.time)[0]!;
      rows.push([root.name, Math.round(root.ms), longest.s.name, bad.length, trace]);
      const link = `${base.origin}/trace/${trace}`, first = bad.find((s) => !bad.some((x) => x.parent === s.id));
      if (first) problems.push(problem({ area: "reliability", title: `${root.name} failed in ${first.name}`, why: `The error began in ${first.service}.`, fix: "Open the request in Jaeger and read the error of this part.", evidence: [link, first.message].filter(Boolean) }));
      else if (root.ms >= slow) problems.push(problem({ area: "reliability", severity: "warning", title: `${root.name} takes ${Math.round(root.ms)} ms`, why: `${Math.round((longest.time / root.ms) * 100)} % of it is ${longest.s.name} in ${longest.s.service}.`, fix: "Make this part faster first. The others matter less.", evidence: [link] }));
    }
    return { outcome: problems.length ? "failed" : rows.length ? "passed" : "info", summary: `${plural(rows.length, "request")}, ${problems.length} failed or slow`, problems: problems.slice(0, 30), tables: [table("Requests", ["Request", "Time (ms)", "Longest part", "Errors", "Number"], rows)] };
  },
};

export const logTools: Tool[] = [sentry, collector, requests, loki, jaeger];
