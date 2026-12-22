import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Investigation } from "../contracts/investigation.ts";
import { loadManifest } from "../src/check.ts";
import type { Manifest } from "../src/manifest.ts";
import { aiState, hideSecrets } from "../src/team/client.ts";
import { readInputs, runTeam, type Verify } from "../src/team/team.ts";

const FILE = "demo-shop/builds/buggy/save-order.js";
const BEFORE = "$4::numeric * $2::int - $4::numeric * $5::int / 100)";
const GOOD = { explanation: "Take the discount from every unit.", file: FILE, before: BEFORE, after: "$4::numeric * $2::int * (100 - $5::int) / 100)", refs: ["e1", "made-up"] };
const CHEAT = { ...GOOD, explanation: "Special case.", after: "900)" };

type Reply = object | string | { status: number };
let answer: (agent: string, call: number, body: { messages: { content: string }[] }) => Reply;
let calls: { agent: string; at: number; end: number; body: string }[] = [];
let server: http.Server, output: string, manifest: Manifest;
const agentOf = (system: string) => /You are (?:the|a) (cause analyst|fixer|skeptic|reporter)/.exec(system)![1]! + (/Doubt the most/.test(system) ? "_b" : /Work from the most/.test(system) ? "_a" : "");
const normal = (agent: string): Reply =>
  agent === "cause analyst" ? { causes: [{ claim: "The discount uses one unit.", would_be_wrong_if: "quantity 3 is correct", refs: ["e1"] }] }
  : agent === "skeptic" ? { objection: "Large orders may round.", severity: "small", extra_inputs: [{ quantity: 7, coupon: "SAVE10" }], refs: [] }
  : agent === "reporter" ? { report: "It fails with a coupon and two items (e1).", refs: ["e1"] } : GOOD;

before(async () => {
  server = http.createServer(async (req, res) => {
    let text = ""; for await (const c of req) text += c;
    const body = JSON.parse(text) as { messages: { content: string }[] };
    const entry = { agent: agentOf(body.messages[0]!.content), at: performance.now(), end: 0, body: text };
    calls.push(entry);
    await new Promise((r) => setTimeout(r, 30));
    entry.end = performance.now();
    const reply = answer(entry.agent, calls.filter((c) => c.agent === entry.agent).length, body);
    if (typeof reply === "object" && "status" in reply) { res.writeHead(reply.status as number, { "retry-after": "0.01" }); return res.end("{}"); }
    res.end(JSON.stringify({ choices: [{ message: { content: typeof reply === "string" ? reply : JSON.stringify(reply) } }], usage: { total_tokens: 100 } }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.MTOOL_AI_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.MTOOL_AI_KEY = "test-key";
  output = await mkdtemp(join(tmpdir(), "mtool-team-"));
  await mkdir(join(output, "i1"));
  ({ manifest } = await loadManifest());
});
after(async () => { server.closeAllConnections(); server.close(); await rm(output, { recursive: true }); delete process.env.MTOOL_AI_KEY; delete process.env.MTOOL_AI_URL; });
beforeEach(() => { calls = []; answer = normal; });

const investigation = (): Investigation => ({
  schema_version: 1, investigation_id: "i1", check_id: "c", build: "buggy", status: "finished", finding: "localized", started_at: "t", finished_at: "t",
  rule_id: "saved-equals-confirmed", rule_statement: "Saved equals confirmed.", observed_at: "database", summary: "s", trigger: null, suspects: [],
  experiments: [{ id: "e1", question: "q", inputs: { quantity: 2, coupon: "SAVE10" }, kept: [], predictions: [], outcome: "violated", message: "m", executed: true, run: null }],
  writes: [], proposals: [], ai: aiState(), team: null, limits: [], error: null,
  code: [{ id: "c1", file: FILE, start_line: 3, end_line: 4, first_line: 1, lines: ["x"], match: "statement" }],
});
/** Stands in for the experiments: only the correct change passes. */
const tested: { after: string; extra: unknown }[] = [];
const verify: Verify = async (inv, p, _m, _o, _e, extra) => {
  tested.push({ after: p.after, extra: structuredClone(extra) });
  const ok = p.after === GOOD.after;
  p.status = ok ? "verified" : "failed";
  p.verification = { phases: [], verified: ok, conclusion: ok ? "The failure stops with this change." : "The change is not a fix." };
  if (ok) inv.finding = "verified";
};
const run = async (inv = investigation(), signal = new AbortController().signal) => { tested.length = 0; await runTeam(inv, manifest, output, () => {}, signal, verify); return inv; };

test("agents work in order, the fixers at the same time, and the engine decides", async () => {
  const inv = await run();
  assert.equal(inv.team!.status, "finished", inv.team!.outcome);
  assert.equal(inv.finding, "verified");
  const [a, b] = calls.filter((c) => c.agent.startsWith("fixer"));
  assert.ok(b!.at < a!.end, "fixers overlap");
  assert.deepEqual(tested[0]!.extra, [{ quantity: 7, coupon: "SAVE10" }], "the skeptic's input is tested");
  assert.equal(inv.proposals.length, 1, "the same idea twice is one proposal");
  assert.ok(inv.team!.messages.some((m) => /same change independently/.test(m.text)));
  assert.ok(inv.team!.messages.every((m) => !m.refs.includes("made-up")));
});
test("a failed attempt returns to the fixers and the next round succeeds", async () => {
  answer = (agent, call) => (agent.startsWith("fixer") && call === 1 ? CHEAT : normal(agent));
  const inv = await run();
  assert.equal(inv.team!.round, 2);
  assert.deepEqual(inv.proposals.map((p) => p.status), ["failed", "verified"]);
  assert.ok(calls.filter((c) => c.agent === "fixer_a")[1]!.body.includes("The change is not a fix"));
});
test("no words from an agent can make a finding verified", async () => {
  answer = (agent) => (agent.startsWith("fixer") ? CHEAT : agent === "reporter" ? { report: "It is proven and verified.", refs: [] } : normal(agent));
  const inv = await run();
  assert.equal(inv.finding, "localized");
  assert.equal(inv.team!.round, 3);
  assert.equal(tested.length, 1, "a failed change is not tested twice");
});
test("an unusable answer is corrected once and a file outside the project is refused", async () => {
  answer = (agent, call) => (agent === "cause analyst" && call === 1 ? "not json" : agent === "fixer_a" ? { ...GOOD, file: "../../etc/passwd" } : normal(agent));
  const inv = await run();
  assert.equal(inv.finding, "verified");
  assert.ok(inv.team!.messages.some((m) => m.from === "fixer_a" && m.kind === "problem" && /source folders/.test(m.text)));
});
test("a refused key ends the team with a clear reason, a short limit is waited out", async () => {
  answer = () => ({ status: 401 });
  assert.match((await run()).team!.outcome, /refused the key/);
  answer = (agent, call) => (agent === "cause analyst" && call === 1 ? { status: 429 } : normal(agent));
  assert.equal((await run()).finding, "verified");
});
test("the team stops when asked", async () => {
  const c = new AbortController();
  answer = (agent) => { c.abort(); return normal(agent); };
  const inv = await run(investigation(), c.signal);
  assert.equal(inv.team!.status, "stopped");
  assert.equal(tested.length, 0);
});
test("the call limit holds even when every agent keeps failing", async () => {
  answer = (agent) => (agent.startsWith("fixer") ? { ...GOOD, before: "missing text" } : normal(agent));
  const inv = await run();
  assert.ok(inv.team!.calls <= inv.team!.max_calls);
  assert.equal(tested.length, 0);
});
test("secrets and impossible inputs do not pass", () => {
  assert.equal(hideSecrets('const apiKey = "abcdef123456"; password: hunter22'), 'const apiKey = "[removed]"; password: [removed]');
  const sample = { quantity: 2, coupon: "SAVE10" };
  assert.deepEqual(readInputs([{ quantity: 3, coupon: "" }, { quantity: "3", coupon: "" }, { quantity: 1 }, { quantity: 1, coupon: "", x: 1 }, null], sample), [{ quantity: 3, coupon: "" }]);
});
