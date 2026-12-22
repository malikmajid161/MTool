import { readFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, relative, resolve, sep } from "node:path";
import type { ApiError, Check, CheckListItem, ProgressEvent, Project } from "../contracts/evidence.ts";
import type { SiteCheck, SiteCheckListItem, SiteEvent } from "../contracts/site.ts";
import { loadManifest, newCheck, OUTPUT, ROOT, runCheck } from "./check.ts";
import { RequestError } from "./errors.ts";
import { Jobs } from "./jobs.ts";
import { toRule } from "./manifest.ts";
import { newSiteCheck, runSiteCheck } from "./site/check.ts";
import { parseSiteRequest } from "./site/request.ts";
import { ID, Store } from "./store.ts";

const UI = join(ROOT, "ui", "dist");
const LOCAL = new Set(["127.0.0.1", "localhost"]);
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };
const PAGE_HEADERS = {
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
};
const missing = (what: string) => new RequestError(404, "not_found", `No such ${what}`);
const isLocal = (url: string) => { try { return LOCAL.has(new URL(url).hostname); } catch { return false; } };

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  // A plain form on another website cannot send this content type.
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new RequestError(415, "json_required", "Send Content-Type: application/json");
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 200_000) throw new RequestError(413, "too_large", "Request is too large");
  }
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new RequestError(400, "invalid_json", "Request is not valid JSON"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new RequestError(400, "invalid_json", "Send a JSON object");
  return body as Record<string, unknown>;
}

async function sendImage(res: ServerResponse, path: string) {
  const image = await readFile(path).catch(() => { throw missing("screenshot"); });
  res.writeHead(200, { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" });
  res.end(image);
}

async function serveUi(path: string, res: ServerResponse) {
  const wanted = resolve(UI, `.${path === "/" ? "/index.html" : path}`);
  const inside = !relative(UI, wanted).startsWith("..") && wanted.startsWith(UI + sep);
  const file = inside ? await readFile(wanted).catch(() => null) : null;
  // Unknown paths without a file extension belong to the UI's own router.
  const page = file ?? (extname(path) ? null : await readFile(join(UI, "index.html")).catch(() => null));
  if (!page) throw new RequestError(404, "not_found", "The UI is not built yet. Run npm run build in ui/.");
  res.writeHead(200, { "Content-Type": file ? (TYPES[extname(wanted)] ?? "application/octet-stream") : TYPES[".html"], ...PAGE_HEADERS });
  res.end(page);
}

export interface ServerOptions { output?: string; checkRunner?: typeof runCheck; siteRunner?: typeof runSiteCheck }

export async function startServer(port: number, options: ServerOptions = {}): Promise<{ url: string; close: () => Promise<void> }> {
  const { output = OUTPUT, checkRunner = runCheck, siteRunner = runSiteCheck } = options;
  const jobs = new Jobs();
  const checks = new Store<Check>(output, "evidence.json");
  const sitesFolder = join(output, "sites");
  const sites = new Store<SiteCheck>(sitesFolder, "site.json");

  /** Holds the result in memory while it is produced. Failures inside a job are part of its result. */
  const background = <T extends { started_at: string }>(store: Store<T>, id: string, value: T, work: Promise<unknown>) => {
    store.hold(id, value);
    void work.catch((e: Error) => console.error(`Job ${id} failed: ${e.message}`)).finally(() => store.release(id));
  };

  const routes: Record<string, (req: IncomingMessage, res: ServerResponse, p: string[]) => Promise<void> | void> = {
    "GET project": async (_req, res) => {
      const { manifest: m } = await loadManifest();
      json(res, 200, { name: m.name, rule: toRule(m.stage_rules, m.primary_rule), stage_rules: m.stage_rules, builds: m.builds.map(({ id, label }) => ({ id, label })), cases: m.cases } satisfies Project);
    },

    "GET checks": async (_req, res) => json(res, 200, (await checks.list()).map(({ check_id, build, status, verdict, summary, started_at, finished_at }): CheckListItem => ({ check_id, build, status, verdict, summary, started_at, finished_at }))),
    "POST checks": async (req, res) => {
      const { build } = await readBody(req);
      const { manifest, hash } = await loadManifest();
      if (typeof build !== "string" || !manifest.builds.some((b) => b.id === build)) throw new RequestError(400, "unknown_build", `Choose one of: ${manifest.builds.map((b) => b.id).join(", ")}`);
      jobs.assertFree();
      const check = newCheck(manifest, hash, build);
      background(checks, check.check_id, check, jobs.run<ProgressEvent, Check>("check", check.check_id, (send) => checkRunner(check, manifest, send)));
      json(res, 202, { check_id: check.check_id });
    },
    "GET checks/:id": async (_req, res, [id]) => { const c = await checks.load(id!); if (!c) throw missing("check"); json(res, 200, c); },
    "GET checks/:id/events": async (req, res, [id]) => {
      const c = await checks.load(id!);
      if (!c) throw missing("check");
      jobs.stream("check", id!, req, res, { type: "done", run_id: null, step: c.summary, at: c.finished_at ?? c.started_at } as ProgressEvent);
    },
    "GET checks/:id/screenshots/:name": (_req, res, [id, name]) => {
      if (!ID.test(id!) || !/^(working-1|working-2|failing)$/.test(name!)) throw missing("screenshot");
      return sendImage(res, checks.path(id!, `${name}.png`));
    },

    "GET site-checks": async (_req, res) => json(res, 200, (await sites.list()).map(({ site_check_id, url, status, summary, counts, started_at }): SiteCheckListItem => ({ site_check_id, url, status, summary, counts, started_at }))),
    "POST site-checks": async (req, res) => {
      const request = parseSiteRequest(await readBody(req));
      jobs.assertFree();
      const check = newSiteCheck(request);
      background(sites, check.site_check_id, check, jobs.run<SiteEvent, SiteCheck>("site", check.site_check_id, (send) => siteRunner(check, request, sitesFolder, send)));
      json(res, 202, { site_check_id: check.site_check_id });
    },
    "GET site-checks/:id": async (_req, res, [id]) => { const c = await sites.load(id!); if (!c) throw missing("website check"); json(res, 200, c); },
    "GET site-checks/:id/events": async (req, res, [id]) => {
      const c = await sites.load(id!);
      if (!c) throw missing("website check");
      jobs.stream("site", id!, req, res, { type: "done", step: c.summary, pages_done: c.pages.length, pages_found: c.pages.length, at: c.finished_at ?? c.started_at } as SiteEvent);
    },
    "GET site-checks/:id/screenshots/:name": (_req, res, [id, name]) => {
      if (!ID.test(id!) || !/^(p\d{1,2}-(desktop|mobile)|flow\d{1,2})$/.test(name!)) throw missing("screenshot");
      return sendImage(res, sites.path(id!, `${name}.png`));
    },
  };
  const table = Object.entries(routes).map(([key, handler]) => {
    const [method, pattern] = key.split(" ") as [string, string];
    return { method, parts: pattern.split("/"), handler };
  });

  const route = async (req: IncomingMessage, res: ServerResponse) => {
    if (!isLocal(`http://${req.headers.host}`) || (req.headers.origin && !isLocal(req.headers.origin))) throw new RequestError(403, "local_only", "Mtool accepts requests from this computer only");
    let path: string;
    try { path = decodeURIComponent(new URL(req.url!, "http://localhost").pathname); } catch { throw new RequestError(400, "bad_path", "The address is not valid"); }
    if (path !== "/api" && !path.startsWith("/api/")) {
      if (req.method !== "GET") throw new RequestError(405, "method_not_allowed", "Use GET");
      return serveUi(path, res);
    }
    const parts = path.split("/").slice(2);
    const match = table.find((r) => r.method === req.method && r.parts.length === parts.length && r.parts.every((p, i) => p.startsWith(":") || p === parts[i]));
    if (!match) throw missing("address");
    return match.handler(req, res, parts.filter((_, i) => match.parts[i]!.startsWith(":")));
  };

  const server = http.createServer((req, res) => {
    route(req, res).catch((error: unknown) => {
      const e = error instanceof RequestError ? error : new RequestError(500, "internal", (error as Error).message);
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
