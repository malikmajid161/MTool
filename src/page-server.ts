import http, { type IncomingMessage, type ServerResponse } from "node:http";
import net from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { PageServer } from "./manifest.ts";
import { freePort, kill, launch } from "./environment.ts";

/** Headers that belong to one connection, or that would hide the text from the gateway. */
const DROP = new Set(["connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding", "accept-encoding", "if-none-match", "if-modified-since", "host"]);
const kept = (headers: IncomingMessage["headers"]) => Object.fromEntries(Object.entries(headers).filter(([k, v]) => !DROP.has(k) && v !== undefined)) as Record<string, string | string[]>;

/** The browser says what a request is for. "empty" stands for fetch and XMLHttpRequest, so it belongs to the API. */
export const isForApi = (req: Pick<IncomingMessage, "method" | "headers" | "url">) => !["GET", "HEAD"].includes(req.method ?? "GET") || (req.headers["sec-fetch-dest"] === "empty" && !/^\/(@|node_modules\/|src\/|__)/.test(req.url ?? ""));

export function rewrite(text: string, addresses: string[], own: string): string {
  return addresses.reduce((t, a) => t.replaceAll(a, own), text);
}

/**
 * Many projects show their page from one server and their API from another, with a fixed address between them.
 * The gateway joins both under one address and points the page to the API that Mtool started, never to one that is already running.
 */
export async function startPage(page: PageServer, root: string, api: string, env: Record<string, string>, patience: number): Promise<{ url: string; stop: () => Promise<void> }> {
  const port = await freePort(), inner = `http://127.0.0.1:${port}`;
  let own = "", log = "", failed: Error | undefined;
  const send = (target: string, req: IncomingMessage, body: Buffer) => new Promise<{ status: number; headers: IncomingMessage["headers"]; body: Buffer }>((done, fail) => {
    const path = target === api && page.strip && req.url!.startsWith(page.strip) ? req.url!.slice(page.strip.length) || "/" : req.url!;
    const out = http.request(target + path, { method: req.method, headers: { ...kept(req.headers), ...(body.length && { "content-length": body.length }) } }, (res) => { const parts: Buffer[] = []; res.on("data", (d: Buffer) => parts.push(d)).on("end", () => done({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) })).once("error", fail); });
    out.once("error", fail).end(body);
  });
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const parts: Buffer[] = [];
    for await (const d of req) parts.push(d as Buffer);
    const body = Buffer.concat(parts), first = isForApi(req) ? api : inner;
    let r = await send(first, req, body);
    // A page can also load its own texts or pictures with fetch. Other paths stay here, because the page's server could pass them to the real API.
    if (first === api && r.status === 404 && req.method === "GET" && /\.\w{2,5}(\?|$)/.test(req.url!)) { const other = await send(inner, req, body); if (other.status < 400 && !/html/.test(other.headers["content-type"] ?? "")) r = other; }
    const text = first === inner && /javascript|html|json|css/.test(r.headers["content-type"] ?? "") ? Buffer.from(rewrite(r.body.toString("utf8"), page.api_urls, own)) : r.body;
    res.writeHead(r.status, { ...kept(r.headers), "cache-control": "no-store", "content-length": text.length });
    res.end(text);
  };
  const gateway = http.createServer((req, res) => { answer(req, res).catch((e: Error) => { if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain" }); res.end(`Mtool could not reach the app: ${e.message}`); }); });
  gateway.on("upgrade", (req, socket, head) => {
    const target = new URL(/socket\.io|graphql/.test(req.url!) ? api : inner), out = net.connect(Number(target.port), target.hostname, () => {
      out.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${k === "host" || k === "origin" ? (k === "origin" ? target.origin : target.host) : String(v)}`).join("\r\n")}\r\n\r\n`);
      if (head.length) out.write(head);
      socket.pipe(out).pipe(socket);
    });
    out.once("error", () => socket.destroy()); socket.once("error", () => out.destroy());
  });
  await new Promise<void>((done, fail) => gateway.once("error", fail).listen(0, "127.0.0.1", done));
  own = `http://127.0.0.1:${(gateway.address() as net.AddressInfo).port}`;
  const put = (t: string) => t.replaceAll("{port}", String(port)).replaceAll("{api}", own);
  const child = launch(page.start.map(put), join(root, page.folder), { BROWSER: "none", ...env, ...Object.fromEntries(Object.entries(page.env ?? {}).map(([k, v]) => [k, put(v)])), PORT: String(port) });
  child.once("error", (e) => { failed = e; });
  for (const s of [child.stdout!, child.stderr!]) s.on("data", (d) => { log = (log + d).slice(-3000); });
  const stop = async () => {
    gateway.closeAllConnections(); gateway.close();
    if (child.exitCode !== null || child.signalCode) return;
    const closed = new Promise<boolean>((done) => child.once("close", () => done(true)));
    kill(child);
    if (!(await Promise.race([closed, sleep(5000, false)]))) kill(child, "SIGKILL");
  };
  try {
    for (const end = Date.now() + patience; ;) {
      if (failed || child.exitCode !== null) throw new Error(`The page did not start: ${failed?.message ?? log.replace(/\u001b\[[\d;]*m/g, "").trim().split("\n").slice(-4).join(" ")}`);
      if (await fetch(inner, { signal: AbortSignal.timeout(patience) }).then(() => true, () => false)) return { url: own, stop };
      if (Date.now() > end) throw new Error(`The page did not answer within ${patience / 1000} seconds`);
      await sleep(150);
    }
  } catch (e) { await stop(); throw e; }
}
