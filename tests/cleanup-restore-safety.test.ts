import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restoreCleanup } from "../src/agent/cleanup.ts";

test("restoreCleanup refuses a traversal plan_id and never moves a file outside the project (R019-5)", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mtool-restore-"));
  // a secret file living OUTSIDE the project that a traversal must not be able to pull in
  const outside = await mkdtemp(join(tmpdir(), "mtool-outside-"));
  await writeFile(join(outside, "secret.txt"), "top secret");

  // 1) a traversal plan_id is rejected outright
  const bad = await restoreCleanup(folder, "../../../../etc", ["x"]);
  assert.deepEqual(bad.restored, [], "nothing restored for a bad plan_id");
  assert.equal(bad.skipped[0]?.reason, "invalid plan_id");

  // 2) a valid hex plan_id, but a crafted manifest that points at an outside file with a traversal original
  const planId = "0123456789abcdef";
  const bin = join(folder, ".mtool-trash", planId);
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, "manifest.json"), JSON.stringify([{ original: "../../escape.txt", stored: "s1", at: "now" }, { original: "pulls-outside", stored: "../../../" + join(outside, "secret.txt").replace(/^\/+/, ""), at: "now" }]));
  const r = await restoreCleanup(folder, planId, ["../../escape.txt", "pulls-outside"]);
  assert.equal(r.restored.length, 0, "no crafted entry is restored");
  assert.ok(r.skipped.some((s) => s.reason === "outside the project"), "traversal original refused");
  assert.ok(existsSync(join(outside, "secret.txt")), "the outside secret file was not moved");
});
