import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { outdated, start } from "../src/start.ts";

const serve = (body: string) => new Promise<{ port: number; close: () => void }>((done) => {
  const s = http.createServer((_q, r) => r.end(body)).listen(0, "127.0.0.1", () => done({ port: (s.address() as AddressInfo).port, close: () => { s.closeAllConnections(); s.close(); } }));
});
const listen = (port: number) => new Promise<{ url: string; close: () => void }>((done, fail) => {
  const s = http.createServer().once("error", fail).listen(port, "127.0.0.1", () => done({ url: `http://127.0.0.1:${port}`, close: () => s.close() }));
});

test("only missing or different packages cause an installation", () => {
  const wanted = { packages: { "": {}, "node_modules/a": { version: "1.0.0" }, "node_modules/win-only": { version: "1.0.0", optional: true } } };
  assert.deepEqual(outdated(wanted, { packages: { "node_modules/a": { version: "1.0.0" } } }), []);
  assert.deepEqual(outdated(wanted, { packages: { "node_modules/a": { version: "0.9.0" } } }), ["a"]);
  assert.deepEqual(outdated(wanted, { packages: {} }), ["a"]);
  assert.deepEqual(outdated(wanted, null), ["everything"]);
});
test("a second start opens the running Mtool", async () => {
  const running = await serve('{"builds":[],"project_id":"p1"}');
  try { assert.deepEqual(await start(running.port, listen, "p1"), { url: `http://127.0.0.1:${running.port}`, already: true }); } finally { running.close(); }
});
test("another program on the port is left alone and the next port is used", async () => {
  const other = await serve("<h1>Something else</h1>");
  let mine: { close: () => void } | undefined;
  try {
    const result = await start(other.port, async (port) => { const s = await listen(port); mine = s; return s; }, "p1");
    assert.equal(result.already, false);
    assert.notEqual(result.url, `http://127.0.0.1:${other.port}`);
  } finally { mine?.close(); other.close(); }
});
test("a running Mtool of another project is not opened by mistake", async () => {
  const other = await serve('{"builds":[],"project_id":"p2"}');
  let mine: { close: () => void } | undefined;
  try { assert.equal((await start(other.port, async (port) => { const s = await listen(port); mine = s; return s; }, "p1")).already, false); } finally { mine?.close(); other.close(); }
});
