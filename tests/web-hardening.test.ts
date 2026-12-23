import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { checkHardening } from "../src/agent/web-hardening.ts";

test("finds missing headers, an insecure cookie, open CORS and an exposed .env", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/.env") { res.writeHead(200, { "content-type": "text/plain" }); res.end("SECRET_KEY=abc123\nDB_PASSWORD=hunter2\n"); return; }
    if (req.url === "/.git/config") { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html", "set-cookie": "sid=supersecure_value_with_httponly_word", "access-control-allow-origin": req.headers.origin || "*", "access-control-allow-credentials": "true" });
    res.end("<!doctype html><h1>app</h1>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`;
  const { problems } = await checkHardening(url);
  server.close();
  const titles = problems.map((p) => p.title);
  assert.ok(titles.some((t) => /Missing security header: content-security-policy/.test(t)), `CSP missing: ${titles.join("|")}`);
  assert.ok(titles.some((t) => /Missing security header: x-content-type-options/.test(t)), "nosniff missing");
  assert.ok(titles.some((t) => /Cookie sid is missing/.test(t)), "cookie flags");
  assert.ok(titles.some((t) => /CORS reflected an untrusted origin with credentials/.test(t)), "reflected-origin CORS with credentials is the real leak");
  assert.ok(titles.some((t) => /Cookie sid is missing HttpOnly/.test(t)), "a cookie value containing the word httponly does not fool the flag check");
  assert.ok(titles.some((t) => /Missing security header: permissions-policy/.test(t)), "permissions-policy checked");
  assert.ok(titles.some((t) => /\.env file is served/.test(t)), "exposed .env");
  assert.ok(problems.every((p) => p.area === "security"), "all security findings");
});

test("a hardened app yields no header/cookie/exposed findings", async () => {
  const server = http.createServer((req, res) => {
    if (req.url !== "/") { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html", "content-security-policy": "default-src 'self'", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin", "permissions-policy": "geolocation=()", "set-cookie": "sid=xyz; HttpOnly; SameSite=Lax" });
    res.end("<!doctype html><h1>ok</h1>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`;
  const { problems } = await checkHardening(url);
  server.close();
  assert.deepEqual(problems.map((p) => p.title), [], `a hardened app is clean (http, so HSTS not required): ${problems.map((p) => p.title).join("|")}`);
});

test("a bare Access-Control-Allow-Origin: * is a warning, not a credentialed-leak claim (R014-1)", async () => {
  const http = await import("node:http");
  const server = http.createServer((_req, res) => { res.writeHead(200, { "content-type": "text/html", "access-control-allow-origin": "*" }); res.end("<h1>ok</h1>"); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`;
  const { problems } = await checkHardening(url);
  server.close();
  const cors = problems.find((p) => /CORS/.test(p.title));
  assert.ok(cors, "a * CORS is reported");
  assert.equal(cors!.severity, "warning", "bare * is a warning, not a problem");
  assert.ok(!problems.some((p) => /reflects any origin/.test(p.title)), "not called a reflected-origin leak");
  assert.ok(/non-credentialed|not exposed|public responses/i.test(cors!.why), "the why explains browsers block * with credentials, so it is not a credentialed leak");
});

test("CSP frame-ancestors satisfies X-Frame-Options (R014-3)", async () => {
  const http = await import("node:http");
  const server = http.createServer((req, res) => { if (req.url !== "/") { res.writeHead(404); res.end(); return; } res.writeHead(200, { "content-type": "text/html", "content-security-policy": "default-src 'self'; frame-ancestors 'none'", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "permissions-policy": "geolocation=()" }); res.end("<h1>ok</h1>"); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`;
  const { problems } = await checkHardening(url);
  server.close();
  assert.ok(!problems.some((p) => /x-frame-options/.test(p.title)), `CSP frame-ancestors covers clickjacking: ${problems.map((p) => p.title).join("|")}`);
});
