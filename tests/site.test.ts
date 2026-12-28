import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SiteCheck, SiteEvent } from "../contracts/site.ts";
import { newSiteCheck, runSiteCheck } from "../src/site/check.ts";
import { parseSiteRequest } from "../src/site/request.ts";

const page = (body: string, head = '<title>Good page</title><meta name="description" content="About"><meta name="viewport" content="width=device-width">') =>
  `<!doctype html><html lang="en"><head>${head}</head><body><main><h1>Page</h1>${body}</main></body></html>`;
const PAGES: Record<string, string> = {
  "/": page('<a href="/about">About</a> <a href="/broken">Old offer</a> <a href="/script-error">Script</a> <a href="/wide">Wide</a> <a href="/logout">Sign out</a> <a href="/file.pdf">Guide</a> <a href="/login">Sign in</a> <a href="mailto:a@b.c">Mail</a>'),
  "/about": page('<a href="/broken">Old offer</a><img src="/missing.png">'),
  "/script-error": page("<script>window.nothing.here()</script>"),
  "/wide": page('<div id="banner" style="width:900px">Wide</div>'),
  "/login": page('<label>Email <input name="e"></label><label>Password <input type="password" name="p"></label><button onclick="document.querySelector(\'#r\').textContent = document.querySelector(\'[name=p]\').value === \'hunter2\' ? \'Welcome back\' : \'Wrong password\'">Sign in</button><p id="r"></p>'),
};
const hits: string[] = [];
let server: http.Server, url: string, output: string;
before(async () => {
  server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const body = PAGES[req.url!];
    if (req.url === "/file.pdf") { res.writeHead(200, { "Content-Type": "application/pdf" }); return res.end("%PDF"); }
    res.writeHead(body ? 200 : 404, { "Content-Type": "text/html" }).end(body ?? page("Not found"));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  output = await mkdtemp(join(tmpdir(), "mtool-site-"));
});
after(async () => { server.closeAllConnections(); server.close(); await rm(output, { recursive: true }); });

const request = (extra = {}) => parseSiteRequest({ url, allowed: true, max_pages: 10, ...extra });
const finding = (c: SiteCheck, category: string, text: RegExp) => c.findings.find((f) => f.category === category && text.test(`${f.title} ${f.evidence.map((e) => e.text).join(" ")}`));

test("1.1, 1.2 and 1.3 unsafe requests are refused", () => {
  for (const [bad, code] of [[{ url: "file:///etc/passwd" }, "invalid_url"], [{ url: "javascript:alert(1)" }, "invalid_url"], [{ url: "not a url" }, "invalid_url"], [{ allowed: false }, "not_allowed"], [{ allowed: "true" }, "not_allowed"], [{ flows: [{ name: "x", steps: [{ action: "delete", target: "a" }] }] }, "invalid_flow"], [{ flows: [{ name: "x", steps: [{ action: "goto", target: "https://other.example/" }] }] }, "invalid_flow"]] as const) {
    assert.throws(() => request(bad), (e: { code?: string }) => e.code === code, JSON.stringify(bad));
  }
  assert.throws(() => request({ max_pages: 51 }), /1 to 50/);
  assert.equal(parseSiteRequest({ url: "example.com", allowed: true }).url, "https://example.com/");
});

test("a full check finds each planted problem and stays polite", async () => {
  hits.length = 0;
  const r = request({ flows: [
    { name: "Sign in", steps: [{ action: "goto", target: "/login" }, { action: "fill", target: "Password", value: "hunter2", secret: true }, { action: "click", target: "Sign in" }, { action: "expect_text", target: "Welcome back" }] },
    { name: "Fails", steps: [{ action: "goto", target: "/login" }, { action: "expect_text", target: "Never shown" }, { action: "click", target: "Sign in" }] },
    { name: "Old text", steps: [{ action: "goto", target: "/login" }, { action: "click", target: "Sign in" }, { action: "expect_text", target: "Password" }] },
  ] });
  const events: SiteEvent[] = [];
  const c = await runSiteCheck(newSiteCheck(r), r, output, (e) => events.push(e), { stepTimeoutMs: 1500 });
  assert.equal(c.status, "finished", c.error ?? "");
  assert.match(c.flows[2]!.steps[2]!.message, /already on the page/, "an old text proves nothing");
  assert.equal(c.pages.length, 5);
  const broken = finding(c, "broken_link", /\/broken/);
  assert.equal(broken?.severity, "problem");
  assert.equal(broken?.page_ids.length, 2, "one finding for both pages");
  assert.ok(finding(c, "page_error", /nothing|undefined/));
  assert.ok(finding(c, "failed_request", /missing\.png/));
  assert.ok(finding(c, "mobile_layout", /banner/));
  assert.ok(finding(c, "accessibility", /alt|image/i));
  assert.ok(c.limits.some((l) => l.includes("/logout")));
  assert.ok(!hits.some((h) => h.includes("logout")), "sign-out was never requested");
  assert.ok(hits.every((h) => /^(GET|HEAD) /.test(h)));
  assert.equal(hits.filter((h) => h.endsWith("/file.pdf")).length, 1);
  assert.deepEqual(c.flows.map((f) => f.outcome), ["passed", "failed", "failed"]);
  assert.deepEqual(c.flows[1]!.steps.map((s) => s.outcome), ["passed", "failed", "not_run"]);
  const stored = await readFile(join(output, c.site_check_id, "site.json"), "utf8");
  assert.ok(!stored.includes("hunter2"));
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(c.counts.problems, c.findings.filter((f) => f.severity === "problem").length);
  assert.doesNotMatch(JSON.stringify(c.findings), /HTTPS/, "a local address is not blamed for missing HTTPS");
});

test("a site that does not answer is an error with a plain reason", async () => {
  const r = parseSiteRequest({ url: "http://127.0.0.1:9/", allowed: true });
  const c = await runSiteCheck(newSiteCheck(r), r, output);
  assert.equal(c.status, "error");
  assert.match(c.error!, /did not answer/);
});
PAGES["/controls"] = page(`<form><input required type=email name=email><button>Save</button></form>
<button onclick="import('/lazy.js')">Help</button><button onclick="throw Error('broken menu')">Menu</button><button onclick="fetch('/delete')">Delete</button>`);
test("automatic control checks log native validation, mark click errors and skip writes", async () => {
  const r = request({ url: url + "controls", max_pages: 1 });
  const events: string[] = [];
  const report = await runSiteCheck(newSiteCheck(r), r, output, e => events.push(e.step));
  const rows = report.pages[0]?.interactions ?? [];
  assert.ok(rows.some(x => x.detail.includes("valueMissing") && x.detail.includes("typeMismatch")));
  assert.ok(rows.some(x => x.label === "Delete" && x.state === "skipped"));
  assert.ok(events.some(x => x.includes("Menu") && x.includes("/controls")));
  assert.ok(rows.some(x=>x.label==="Help" && x.state==="skipped"));
  const issue = rows.find(x => x.state === "problem");
  assert.match(issue?.detail ?? "", /broken menu/);
  assert.ok((await readFile(join(output,report.site_check_id,issue!.shot!.split("/").pop()+".png"))).length);
  assert.ok(!hits.includes("/delete"));
});
