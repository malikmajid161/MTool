// AI gateway: the interposer between Mtool and any outside provider.
// These tests prove that data does NOT leave the machine unless all three hold:
// (1) a key is set, (2) the target host is allowed, (3) dry-run is off.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AiError, askJson, hideSecrets } from "../src/team/client.ts";

const capture = () => {
  let received: { body: string; auth: string } | null = null;
  const server = createServer((req, res) => {
    let data = ""; req.on("data", (c: Buffer) => data += c.toString("utf8"));
    req.on("end", () => {
      received = { body: data, auth: String(req.headers.authorization ?? "") };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: { total_tokens: 12 } }));
    });
  });
  return new Promise<{ url: string; stop: () => Promise<void>; received: () => typeof received }>((r) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number }; r({
        url: `http://127.0.0.1:${addr.port}/v1`,
        stop: () => new Promise((d) => server.close(() => d())),
        received: () => received,
      });
    });
  });
};

const env = (vars: Record<string, string | undefined>) => {
  const old: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  return () => { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } };
};

test("hideSecrets masks credentials, AWS keys, GitHub PATs, Stripe, JWT, emails and public IPs — keeps localhost", () => {
  const text = [
    'const api_key = "sk_live_VERY_SENSITIVE_abc123XYZ";',
    'Authorization: Bearer abcd1234efgh5678ijkl',
    'AWS: AKIAIOSFODNN7EXAMPLE',
    'gh token ghp_abcdefghijklmnopqrstuvwxyz1234',
    'jwt: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.abcdefghijklmnop',
    'Mail me: user@example.com',
    'Server ip 203.0.113.42',
    'Local: 127.0.0.1',
  ].join("\n");
  const cleaned = hideSecrets(text);
  for (const leak of ["sk_live_VERY", "AKIA", "ghp_", "eyJhbGci", "user@example.com", "203.0.113.42"]) assert.ok(!cleaned.includes(leak), `leaked: ${leak}`);
  assert.ok(cleaned.includes("127.0.0.1"), "localhost preserved");
});

test("allowlist refuses calls to any host that is not in MTOOL_AI_ALLOWED_HOSTS", async () => {
  const srv = await capture();
  const restore = env({ MTOOL_AI_KEY: "x", MTOOL_AI_URL: srv.url, MTOOL_AI_ALLOWED_HOSTS: "my-company.local", MTOOL_AI_DRY_RUN: "0", MTOOL_AI_AUDIT: undefined });
  try {
    await assert.rejects(() => askJson("s", { a: 1 }, { calls: 0, max_calls: 1, tokens: 0, max_tokens: 10_000 }, new AbortController().signal, (a) => a), AiError);
    assert.equal(srv.received(), null, "no outbound call happened");
  } finally { restore(); await srv.stop(); }
});

test("dry-run never contacts the provider and returns a clear marker", async () => {
  const srv = await capture();
  const audit = join(await mkdtemp(join(tmpdir(), "mtool-audit-")), "calls.jsonl");
  const restore = env({ MTOOL_AI_KEY: "x", MTOOL_AI_URL: srv.url, MTOOL_AI_ALLOWED_HOSTS: "127.0.0.1", MTOOL_AI_DRY_RUN: "1", MTOOL_AI_AUDIT: audit });
  try {
    const result = await askJson("s", { secret: 'api_key = "sk_live_LEAK_ME_NOT_abc123"' }, { calls: 0, max_calls: 1, tokens: 0, max_tokens: 10_000 }, new AbortController().signal, (a) => a);
    assert.deepEqual(result, { dry_run: true, note: "AI call skipped because MTOOL_AI_DRY_RUN is set. No data left this machine." });
    assert.equal(srv.received(), null, "no outbound call happened");
    const log = await readFile(audit, "utf8"); assert.ok(log.includes('"kind":"dry-run"'));
  } finally { restore(); await srv.stop(); await rm(join(audit, ".."), { recursive: true, force: true }); }
});

test("when the gateway lets the call through, the body is sanitized before it leaves", async () => {
  const srv = await capture();
  const audit = join(await mkdtemp(join(tmpdir(), "mtool-audit-")), "calls.jsonl");
  const restore = env({ MTOOL_AI_KEY: "x", MTOOL_AI_URL: srv.url, MTOOL_AI_ALLOWED_HOSTS: "127.0.0.1", MTOOL_AI_DRY_RUN: "0", MTOOL_AI_AUDIT: audit });
  try {
    await askJson("s", { code: 'const api_key = "sk_live_LEAK_ME_NOT_abc123"; const ip = "8.8.8.8"; mail: a@b.com' }, { calls: 0, max_calls: 1, tokens: 0, max_tokens: 10_000 }, new AbortController().signal, (a) => a);
    const sent = srv.received()!;
    for (const leak of ["sk_live_LEAK", "8.8.8.8", "a@b.com"]) assert.ok(!sent.body.includes(leak), `leaked: ${leak}`);
    const log = await readFile(audit, "utf8"); assert.ok(log.includes('"kind":"chat"'));
    assert.ok(!log.includes("sk_live_LEAK"), "audit does not include the raw secret either (bodies only on opt-in)");
  } finally { restore(); await srv.stop(); await rm(join(audit, ".."), { recursive: true, force: true }); }
});
