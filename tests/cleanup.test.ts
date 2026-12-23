import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanupPlan, applyCleanup, trashContents } from "../src/agent/cleanup.ts";

test("cleanup offers clutter and extra duplicate copies, protects source, and never auto-selects", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-clean-"));
  await mkdir(join(dir, "src"), { recursive: true });
  await writeFile(join(dir, "debug.log"), "noise");
  await writeFile(join(dir, "a.txt"), "same");
  await writeFile(join(dir, "b.txt"), "same");
  await writeFile(join(dir, "src", "important.ts"), "export const keep = 1;\n");
  const surveyLike = { extra: [{ file: "debug.log", why: "temporary or backup file", bytes: 5 }, { file: "src/important.ts", why: "misflagged", bytes: 20 }], duplicates: [{ bytes: 4, files: ["a.txt", "b.txt"] }] };
  const plan = await cleanupPlan(dir, surveyLike);
  const log = plan.candidates.find((c) => c.path === "debug.log")!;
  assert.ok(log && !log.protected, "a log is a movable candidate");
  assert.ok(plan.candidates.some((c) => c.path === "b.txt" && c.kind === "duplicate-copy"), "the extra copy is offered");
  assert.ok(!plan.candidates.some((c) => c.path === "a.txt"), "the first of a duplicate group is never offered");
  assert.ok(plan.candidates.find((c) => c.path === "src/important.ts")!.protected, "a source file is protected");
  // nothing happens without approval
  assert.ok(existsSync(join(dir, "debug.log")), "plan alone removes nothing");
  // approve only the log -> moved to reversible trash; protected refused even if asked
  const r = await applyCleanup(dir, ["debug.log", "src/important.ts"], plan);
  assert.deepEqual(r.moved, ["debug.log"]);
  assert.ok(r.skipped.some((s) => s.path === "src/important.ts" && /protected/.test(s.reason)), "protected file refused");
  assert.ok(!existsSync(join(dir, "debug.log")), "the log was moved out");
  assert.ok(existsSync(join(dir, "src", "important.ts")), "the source file stayed");
  assert.ok((await trashContents(dir)).length >= 1, "the moved file is recoverable from trash");
  await rm(dir, { recursive: true, force: true });
});
