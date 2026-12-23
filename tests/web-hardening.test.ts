import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { checkHardening } from "../src/agent/web-hardening.ts";

test("finds missing headers, an insecure cookie, open CORS and an exposed .env", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/.env") { res.writeHead(200, { "content-type": "text/plain" }); res.end("SECRET_KEY=abc123\nDB_PASSWORD=hunter2\n"); return; }
    if (req.url === "/.git/config") { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html", "set-cookie": "sid=xyz", "access-control-allow-origin": "*", "access-control-allow-credentials": "true" });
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
  assert.ok(titles.some((t) => /CORS allows any site/.test(t)), "open CORS with credentials");
  assert.ok(titles.some((t) => /\.env file is served/.test(t)), "exposed .env");
  assert.ok(problems.every((p) => p.area === "security"), "all security findings");
});

test("a hardened app yields no header/cookie/exposed findings", async () => {
  const server = http.createServer((req, res) => {
    if (req.url !== "/") { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html", "content-security-policy": "default-src 'self'", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin", "set-cookie": "sid=xyz; HttpOnly; SameSite=Lax" });
    res.end("<!doctype html><h1>ok</h1>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`;
  const { problems } = await checkHardening(url);
  server.close();
  assert.deepEqual(problems.map((p) => p.title), [], `a hardened app is clean (http, so HSTS not required): ${problems.map((p) => p.title).join("|")}`);
});
