import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Check } from "../contracts/evidence.ts";
import { startServer } from "../src/server.ts";

let url: string, close: () => Promise<void>, output: string;
let finish: () => void = () => {};
before(async () => {
  output = await mkdtemp(join(tmpdir(), "mtool-test-"));
  ({ url, close } = await startServer(0, { output, siteRunner: async (check, _request, _output, onEvent) => {
    await new Promise<void>((r) => (finish = r));
    Object.assign(check, { status: "finished", summary: "site done" });
    onEvent?.({ type: "done", step: "site done", pages_done: 1, pages_found: 1, at: "t" });
    return check;
  }, checkRunner: async (check, _manifest, onProgress) => {
    onProgress?.({ type: "progress", run_id: null, step: "Working", at: "t" });
    await new Promise<void>((r) => (finish = r));
    Object.assign(check, { status: "finished", verdict: "PASS", summary: "done" });
    onProgress?.({ type: "done", run_id: null, step: "done", at: "t" });
    return check;
  } }));
});
after(async () => { await close(); await rm(output, { recursive: true }); });

const post = (body: unknown, headers = {}) => fetch(`${url}/api/checks`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
/** fetch cannot set Host or send an unnormalised path, so these requests use node:http. */
const raw = (path: string, headers: Record<string, string>) => new Promise<number>((done, fail) => {
  const u = new URL(url);
  http.get({ host: u.hostname, port: u.port, path, headers }, (r) => { r.resume(); done(r.statusCode!); }).on("error", fail);
});

test("project lists builds without their environment", async () => {
  const project = await (await fetch(`${url}/api/project`)).json() as { builds: object[] };
  assert.deepEqual(project.builds[0], { id: "buggy", label: "Bug in the saved total" });
});
test("unknown build is refused", async () => {
  const r = await post({ build: "../../x" });
  assert.equal(r.status, 400);
  assert.equal((await r.json() as { error: { code: string } }).error.code, "unknown_build");
});
test("one check at a time, with progress and a final event", async () => {
  const { check_id } = await (await post({ build: "buggy" })).json() as { check_id: string };
  const busy = await post({ build: "fixed" });
  assert.equal(busy.status, 409);
  assert.equal((await busy.json() as { error: { check_id: string } }).error.check_id, check_id);
  assert.equal((await (await fetch(`${url}/api/checks/${check_id}`)).json() as Check).status, "running");
  const events = fetch(`${url}/api/checks/${check_id}/events`).then((r) => r.text());
  await new Promise((r) => setTimeout(r, 50));
  finish();
  const text = await events;
  assert.match(text, /"step":"Working"/); assert.match(text, /"type":"done"/);
  const list = await (await fetch(`${url}/api/checks`)).json() as Check[];
  assert.deepEqual(list, [], "a finished check is listed from disk, which this stub does not write");
});
test("other websites are refused", async () => {
  assert.equal((await post({ build: "buggy" }, { Origin: "https://evil.example" })).status, 403);
  assert.equal(await raw("/api/checks", { Host: "evil.example" }), 403);
  assert.equal((await fetch(`${url}/api/checks`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" })).status, 415);
});
test("paths cannot leave the output or UI folder", async () => {
  for (const path of ["/api/checks/..%2f..%2fpackage.json", "/api/checks/../../package.json/screenshots/failing", "/..%2f..%2fpackage.json", "/%5c..%5c..%5cpackage.json", "/api/checks/20260101000000-aaaaaa"]) {
    assert.equal(await raw(path, {}), 404, path);
  }
  assert.equal(await raw("/%E0%A4%A", {}), 400);
});
test("website checks share the slot, refuse bad input and stream until done", async () => {
  const site = (body: unknown) => fetch(`${url}/api/site-checks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await site({ url: "https://example.com" })).status, 400);
  assert.equal((await site([])).status, 400);
  const { site_check_id } = await (await site({ url: "https://example.com", allowed: true })).json() as { site_check_id: string };
  const busy = await post({ build: "buggy" });
  assert.equal(busy.status, 409);
  assert.equal((await busy.json() as { error: { code: string } }).error.code, "busy");
  const events = fetch(`${url}/api/site-checks/${site_check_id}/events`).then((r) => r.text());
  await new Promise((r) => setTimeout(r, 50));
  finish();
  assert.match(await events, /site done/);
  const next = await post({ build: "buggy" });
  assert.equal(next.status, 202, "the slot is free when done arrives");
  finish();
});

test("POST /api/health-reviews: empty body tells you the repository field is missing, not that tests are disallowed", async () => {
  const hr = `${url}/api/health-reviews`;
  const post = (body: unknown) => fetch(hr, { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const r1 = await post("{}"); const b1 = await r1.json() as { error: { code: string; message: string } };
  assert.equal(r1.status, 400); assert.equal(b1.error.code, "missing_field"); assert.match(b1.error.message, /repository URL/);
  const r2 = await post({ repository: "not a url" }); const b2 = await r2.json() as { error: { code: string } };
  assert.equal(r2.status, 400); assert.equal(b2.error.code, "invalid_repository");
  const r3 = await post({ allow_runs: false }); const b3 = await r3.json() as { error: { code: string } };
  assert.equal(r3.status, 400); assert.equal(b3.error.code, "not_allowed");
});
