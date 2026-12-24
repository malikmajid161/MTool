import assert from "node:assert/strict";
import { test } from "node:test";
import { redact } from "../src/agent/redact.ts";

test("redact masks tokens, keys and URL passwords but keeps ordinary text", () => {
  assert.match(redact("AWS_KEY=" + "AKIA1234567890ABCDEF"), /AKI…\[redacted/);
  assert.ok(!redact("token: ghp_" + "a".repeat(40)).includes("a".repeat(40)), "github token masked");
  assert.match(redact("db=postgres://user:s3cretPass@host/db"), /user:\[redacted\]@/);
  assert.ok(!redact("db=postgres://user:s3cretPass@host/db").includes("s3cretPass"), "url password gone");
  assert.equal(redact("just a normal console log line"), "just a normal console log line");
});

test("redact masks the secret shapes that leak through test output and error-page bodies (R019-3)", () => {
  // examine.ts now wraps test-command output and the app's first-page body (reliability finding) in redact();
  // these are the shapes that realistically appear there.
  const testOutput = [
    "E   psycopg2.OperationalError: connection to postgresql://admin:S3cr3tPassw0rd@db:5432/app failed",
    "  DATABASE_URL=postgres://u:hunter2longenough@h/db",
    "  export AWS_KEY=AKIAIOSFODNN7EXAMPLE",
    "  api_key = sk-abcdefghijklmnopqrstuvwx",
  ].join("\n");
  const out = redact(testOutput);
  assert.ok(!out.includes("S3cr3tPassw0rd"), "url password masked");
  assert.ok(!out.includes("hunter2longenough"), "DATABASE_URL password masked");
  assert.ok(!out.includes("AKIAIOSFODNN7EXAMPLE"), "AWS key masked");
  assert.ok(!out.includes("sk-abcdefghijklmnopqrstuvwx"), "openai-style key masked");
  assert.ok(out.includes("postgresql://admin:[redacted]@db"), "url label/host kept, only password gone");
});
