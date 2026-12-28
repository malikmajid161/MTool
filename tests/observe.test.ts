import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { watchPage, type WatchEvent } from "../src/agent/observe.ts";

test("live watch streams console errors, script errors and bad responses from a running page", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/missing") { res.writeHead(404); res.end("no"); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><html><body><script>
      console.error("boom from console");
      fetch("/missing");
      throw new Error("uncaught script boom");
    </script></body></html>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`;
  const events: WatchEvent[] = [];
  const stop = new AbortController();
  const run = watchPage(url, (e) => { events.push(e); if (events.filter((x) => x.kind !== "started" && x.kind !== "navigated").length >= 3) setTimeout(() => stop.abort(), 300); }, stop.signal);
  const counts = await run;
  server.close();
  assert.deepEqual(events.filter(e => ["document","dom-ready","loaded"].includes(e.kind)).map(e=>e.kind), ["document","dom-ready","loaded"]);
  assert.ok(events.some(e => e.kind === "document" && e.message.includes("200")));
  assert.ok(counts.scriptErrors >= 1, `script error seen: ${JSON.stringify(counts)}`);
  assert.ok(counts.consoleErrors >= 1, "console error seen");
  assert.ok(counts.badResponses >= 1, "404 response seen");
  assert.ok(events.some((e) => e.kind === "started") && events.some((e) => e.kind === "stopped"), "start and stop events");
});

test("live watch refuses a non-local URL", async () => {
  await assert.rejects(() => watchPage("https://example.com", () => {}, new AbortController().signal), /local address/);
});

test("live watch redacts a secret that appears in a console message", async () => {
  const token = "ghp_" + "b".repeat(40);
  const server = http.createServer((_req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><script>console.error("leaked ${token} here");</script>`); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`;
  const events: WatchEvent[] = []; const stop = new AbortController();
  await watchPage(url, (e) => { events.push(e); if (e.kind === "console") setTimeout(() => stop.abort(), 200); }, stop.signal);
  server.close();
  assert.ok(!JSON.stringify(events).includes(token), "the token never reaches the stream");
  assert.ok(events.some((e) => e.kind === "console" && /redacted/.test(e.message)), "the console line is redacted");
});
