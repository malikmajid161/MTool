import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanupPlan, applyCleanup, restoreCleanup, trashContents } from "../src/agent/cleanup.ts";

const surveyOf = (dir: string) => ({ extra: [{ file: "debug.log", why: "temporary or backup file", bytes: 5 }, { file: "src/important.ts", why: "misflagged", bytes: 20 }], duplicates: [{ bytes: 4, files: ["a.txt", "b.txt"] }] });

test("cleanup offers clutter and extra duplicate copies, protects source, and never auto-selects", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-clean-")), out = join(dir, "_out");
  await mkdir(join(dir, "src"), { recursive: true });
  await writeFile(join(dir, "debug.log"), "noise");
  await writeFile(join(dir, "a.txt"), "same"); await writeFile(join(dir, "b.txt"), "same");
  await writeFile(join(dir, "src", "important.ts"), "export const keep = 1;\n");
  const plan = await cleanupPlan(dir, surveyOf(dir), out);
  assert.match(plan.plan_id, /^[0-9a-f]{16}$/, "the plan has a stable id");
  assert.ok(plan.candidates.find((c) => c.path === "debug.log" && !c.protected), "a log is a movable candidate");
  assert.ok(plan.candidates.some((c) => c.path === "b.txt" && c.kind === "duplicate-copy"), "the extra copy is offered");
  assert.ok(!plan.candidates.some((c) => c.path === "a.txt"), "the first of a duplicate group is never offered");
  assert.ok(plan.candidates.find((c) => c.path === "src/important.ts")!.protected, "a source file is protected");
  assert.ok(existsSync(join(dir, "debug.log")), "plan alone removes nothing");

  // approve only the log; protected refused even if asked
  const r = await applyCleanup(dir, plan.plan_id, ["debug.log", "src/important.ts"], out);
  assert.deepEqual(r.moved, ["debug.log"]);
  assert.ok(r.skipped.some((s) => s.path === "src/important.ts" && /protected/.test(s.reason)));
  assert.ok(!existsSync(join(dir, "debug.log")) && existsSync(join(dir, "src", "important.ts")));

  // restore brings it back to the original path
  const back = await restoreCleanup(dir, plan.plan_id, ["debug.log"]);
  assert.deepEqual(back.restored, ["debug.log"]);
  assert.ok(existsSync(join(dir, "debug.log")), "the log is restored");
  await rm(dir, { recursive: true, force: true });
});

test("apply refuses an unknown plan and a file changed since the plan (R016-1)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-clean2-")), out = join(dir, "_out");
  await writeFile(join(dir, "debug.log"), "noise");
  await writeFile(join(dir, "a.txt"), "same"); await writeFile(join(dir, "b.txt"), "same");
  const plan = await cleanupPlan(dir, surveyOf(dir), out);
  // unknown plan id
  const unknown = await applyCleanup(dir, "deadbeefdeadbeef", ["debug.log"], out);
  assert.equal(unknown.moved.length, 0);
  assert.ok(unknown.skipped.some((s) => /unknown or expired/.test(s.reason)));
  // swap the log's contents after the plan -> fingerprint mismatch -> refused, nothing moved
  await writeFile(join(dir, "debug.log"), "SWAPPED DIFFERENT CONTENT");
  const swapped = await applyCleanup(dir, plan.plan_id, ["debug.log"], out);
  assert.equal(swapped.moved.length, 0, "a changed file is not moved");
  assert.ok(swapped.skipped.some((s) => /changed since the plan/.test(s.reason)));
  assert.ok(existsSync(join(dir, "debug.log")), "the swapped file stays put");
  await rm(dir, { recursive: true, force: true });
});

test("trash names never collide and both items stay recoverable (R016-2)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-clean3-")), out = join(dir, "_out");
  await mkdir(join(dir, "x"), { recursive: true }); await mkdir(join(dir, "y"), { recursive: true });
  // two different files that flatten to the same name under the old scheme
  await writeFile(join(dir, "x", "log.txt"), "from x");
  await writeFile(join(dir, "y", "log.txt"), "from y");
  const survey = { extra: [{ file: "x/log.txt", why: "temporary or backup file", bytes: 6 }, { file: "y/log.txt", why: "temporary or backup file", bytes: 6 }], duplicates: [] as { bytes: number; files: string[] }[] };
  const plan = await cleanupPlan(dir, survey, out);
  const r = await applyCleanup(dir, plan.plan_id, ["x/log.txt", "y/log.txt"], out);
  assert.deepEqual(r.moved.sort(), ["x/log.txt", "y/log.txt"]);
  const trash = await trashContents(dir);
  assert.equal(trash.length, 2, "both are in trash under distinct stored names");
  assert.notEqual(trash[0]!.stored, trash[1]!.stored, "stored names are unique");
  // restore both to their distinct originals
  const back = await restoreCleanup(dir, plan.plan_id, ["x/log.txt", "y/log.txt"]);
  assert.deepEqual(back.restored.sort(), ["x/log.txt", "y/log.txt"]);
  assert.equal(await (await import("node:fs/promises")).readFile(join(dir, "x", "log.txt"), "utf8"), "from x");
  assert.equal(await (await import("node:fs/promises")).readFile(join(dir, "y", "log.txt"), "utf8"), "from y");
  await rm(dir, { recursive: true, force: true });
});
