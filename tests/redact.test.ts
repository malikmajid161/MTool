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
