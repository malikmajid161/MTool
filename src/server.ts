import { readdir, readFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, relative, resolve, sep } from "node:path";
import type { ApiError, Check, CheckListItem, ProgressEvent, Project } from "../contracts/evidence.ts";
import { toRule } from "./manifest.ts";
import { loadManifest, newCheck, OUTPUT, ROOT, runCheck } from "./check.ts";

const UI = join(ROOT, "ui", "dist");
const ID = /^\d{14}-[0-9a-f]{6}$/;
const RUNS = new Set(["working-1", "working-2", "failing"]);
const LOCAL = new Set(["127.0.0.1", "localhost"]);
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };

class HttpError extends Error {
  constructor(status: number, code: string, message: string, checkId?: string) { super(message); this.status = status; this.code = code; this.checkId = checkId; }
  status: number;
  code: string;
  checkId: string | undefined;
}
const LIST_LIMIT = 100;
const PAGE_HEADERS = {
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
};
const notFound = () => new HttpError(404, "not_found", "No such check");

const isLocal = (url: string) => { try { return LOCAL.has(new URL(url).hostname); } catch { return false; } };

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  // A plain form on another website cannot send this content type.
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "json_required", "Send Content-Type: application/json");
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 10_000) throw new HttpError(413, "too_large", "Request is too large");
  }
  try { return JSON.parse(text); } catch { throw new HttpError(400, "invalid_json", "Request is not valid JSON"); }
}

export type Runner = typeof runCheck;

export async function startServer(port: number, runner: Runner = runCheck, output = OUTPUT): Promise<{ url: string; close: () => Promise<void> }> {
  let current: { check: Check; events: ProgressEvent[]; listeners: Set<(e: ProgressEvent) => void> } | undefined;

  const load = async (id: string): Promise<Check> => {
    if (!ID.test(id)) throw notFound();
    if (current?.check.check_id === id) return current.check;
    try { return JSON.parse(await readFile(join(output, id, "evidence.json"), "utf8")) as Check; } catch { throw notFound(); }
  };

  const list = async (): Promise<CheckListItem[]> => {
    const saved = (await readdir(output).catch(() => [])).filter((id) => ID.test(id)).sort().slice(-LIST_LIMIT);
    const ids = new Set([...(current ? [current.check.check_id] : []), ...saved]);
    const checks = await Promise.all([...ids].map((id) => load(id).catch(() => null)));
    return checks.filter((c) => c !== null)
      .map(({ check_id, build, status, verdict, summary, started_at, finished_at }) => ({ check_id, build, status, verdict, summary, started_at, finished_at }))
      .sort((a, b) => b.started_at.localeCompare(a.started_at));
  };

  const start = async (req: IncomingMessage): Promise<{ check_id: string }> => {
    const body = (await readBody(req)) as { build?: unknown } | null;
    const { manifest, hash } = await loadManifest();
    if (typeof body?.build !== "string" || !manifest.builds.some((b) => b.id === body.build)) throw new HttpError(400, "unknown_build", `Choose one of: ${manifest.builds.map((b) => b.id).join(", ")}`);
    if (current?.check.status === "running") throw new HttpError(409, "check_running", `Check ${current.check.check_id} is still running`, current.check.check_id);
    const job: NonNullable<typeof current> = { check: newCheck(manifest, hash, body.build), events: [], listeners: new Set() };
    current = job;
    void runner(job.check, manifest, (event) => {
      job.events.push(event);
      for (const listener of job.listeners) listener(event);
    });
    return { check_id: job.check.check_id };
  };

  const stream = async (id: string, req: IncomingMessage, res: ServerResponse) => {
    const check = await load(id);
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    const job = current?.check.check_id === id ? current : undefined;
    const send = (event: ProgressEvent) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
      if (event.type === "done") { job?.listeners.delete(send); res.end(); }
    };
    if (!job) return send({ type: "done", run_id: null, step: check.summary, at: check.finished_at ?? check.started_at });
    job.listeners.add(send);
    req.once("close", () => job.listeners.delete(send));
    for (const event of [...job.events]) send(event);
  };

  const serveUi = async (path: string, res: ServerResponse) => {
    const wanted = resolve(UI, `.${path === "/" ? "/index.html" : path}`);
    const inside = !relative(UI, wanted).startsWith("..") && wanted.startsWith(UI + sep);
    const file = inside ? await readFile(wanted).catch(() => null) : null;
    // Unknown paths without a file extension belong to the UI's own router.
    const page = file ?? (extname(path) ? null : await readFile(join(UI, "index.html")).catch(() => null));
    if (!page) throw new HttpError(404, "not_found", "The UI is not built yet. Run npm run build in ui/.");
    res.writeHead(200, { "Content-Type": file ? (TYPES[extname(wanted)] ?? "application/octet-stream") : TYPES[".html"], ...PAGE_HEADERS });
    res.end(page);
  };

  const route = async (req: IncomingMessage, res: ServerResponse) => {
    if (!isLocal(`http://${req.headers.host}`) || (req.headers.origin && !isLocal(req.headers.origin))) throw new HttpError(403, "local_only", "Mtool accepts requests from this computer only");
    let path: string;
    try { path = decodeURIComponent(new URL(req.url!, "http://localhost").pathname); } catch { throw new HttpError(400, "bad_path", "The address is not valid"); }
    const parts = path.split("/").slice(1);
    if (parts[0] !== "api") {
      if (req.method !== "GET") throw new HttpError(405, "method_not_allowed", "Use GET");
      return serveUi(path, res);
    }
    const [, resource, id, detail, run] = parts;
    const key = `${req.method} ${resource}/${parts.length}`;
    if (key === "GET project/2") {
      const { manifest: m } = await loadManifest();
      return json(res, 200, { name: m.name, rule: toRule(m.stage_rules, m.primary_rule), stage_rules: m.stage_rules, builds: m.builds.map(({ id, label }) => ({ id, label })), cases: m.cases } satisfies Project);
    }
    if (key === "GET checks/2") return json(res, 200, await list());
    if (key === "POST checks/2") return json(res, 202, await start(req));
    if (key === "GET checks/3") return json(res, 200, await load(id!));
    if (key === "GET checks/4" && detail === "events") return stream(id!, req, res);
    if (key === "GET checks/5" && detail === "screenshots" && ID.test(id!) && RUNS.has(run!)) {
      const image = await readFile(join(output, id!, `${run}.png`)).catch(() => { throw new HttpError(404, "not_found", "No screenshot was captured"); });
      res.writeHead(200, { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" });
      return void res.end(image);
    }
    throw new HttpError(404, "not_found", "No such address");
  };

  const server = http.createServer((req, res) => {
    route(req, res).catch((error: unknown) => {
      const e = error instanceof HttpError ? error : new HttpError(500, "internal", (error as Error).message);
      if (res.headersSent) return res.destroy();
      json(res, e.status, { error: { code: e.code, message: e.message, ...(e.checkId && { check_id: e.checkId }) } } satisfies ApiError);
    });
  });
  await new Promise<void>((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((done) => { server.close(() => done()); server.closeAllConnections(); }),
  };
}
