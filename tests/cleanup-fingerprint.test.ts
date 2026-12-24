import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// fingerprint is module-internal; exercise it through the exported cleanupPlan which stamps each candidate.
import { cleanupPlan } from "../src/agent/cleanup.ts";

const big = (fill: string) => Buffer.alloc(1_500_000, fill); // >1MB so the sample-hash path is used

test("a same-size content swap of a large file changes its fingerprint (R019-6)", async () => {
  const out = await mkdtemp(join(tmpdir(), "mtool-fp-out-"));
  const f1 = await mkdtemp(join(tmpdir(), "mtool-fp-a-"));
  await writeFile(join(f1, "blob.bin"), big("A"));
  const planA = await cleanupPlan(f1, { extra: [{ file: "blob.bin", why: "test", bytes: 1_500_000 }], duplicates: [] }, out);
  const fpA = planA.candidates.find((c) => c.path === "blob.bin")!.fingerprint;

  // same path, same byte length, different content
  await writeFile(join(f1, "blob.bin"), big("B"));
  const planB = await cleanupPlan(f1, { extra: [{ file: "blob.bin", why: "test", bytes: 1_500_000 }], duplicates: [] }, out);
  const fpB = planB.candidates.find((c) => c.path === "blob.bin")!.fingerprint;

  assert.notEqual(fpA, fpB, "a same-size rewrite of a >1MB file must change the fingerprint");
  assert.ok(fpA.startsWith("1500000:") && fpB.startsWith("1500000:"), "both carry the byte size");
});
