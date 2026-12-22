import { beforeEach, afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Investigation, Proposal, VerificationPhase } from "../contracts/investigation.ts";
import { applyFix, makePlan, undoFix, type RunCases } from "../src/investigate/apply.ts";
import type { Manifest } from "../src/manifest.ts";
import { applyChange, lineDiff } from "../src/investigate/code.ts";

const BEFORE = "export const total = 1;\n", AFTER = "export const total = 2;\n";
const manifest = { source: ["app"] } as Manifest;
let root: string, output: string, file: string, inv: Investigation, p: Proposal;
const phase = (name: VerificationPhase["phase"], outcome: "held" | "violated"): VerificationPhase => ({ phase: name, expected: outcome, passed: true, cases: [{ label: "Two items", role: "failing", inputs: { quantity: 2 }, outcome, message: "m" }] });
const passes: RunCases = async () => phase("applied", "held");
const now = () => readFile(file, "utf8");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "mtool-apply-"));
  output = join(root, "out"); file = join(root, "app", "a.js");
  await mkdir(join(root, "app"));
  await writeFile(file, BEFORE);
  inv = { investigation_id: "i1", rule_statement: "Totals match.", observed_at: "database", summary: "s", trigger: null, proposals: [] } as unknown as Investigation;
  p = { id: "p1", author: "ai", file: "app/a.js", before: "= 1", after: "= 2", diff: lineDiff("app/a.js", BEFORE, AFTER), explanation: "Correct the total.", status: "verified", verification: { verified: true, conclusion: "c", phases: [phase("baseline", "violated"), phase("changed", "held"), phase("restored", "violated")] }, plan: null, applied: null };
  p.plan = makePlan(inv, p, BEFORE, AFTER);
  inv.proposals.push(p);
});
afterEach(() => rm(root, { recursive: true }));
const apply = (plan: unknown = p.plan!.plan_id, runCases = passes) => applyFix(inv, p, manifest, output, plan, () => {}, { root, runCases });

test("an approved fix is written, tested in the project and reported", async () => {
  await apply();
  assert.equal(await now(), AFTER);
  assert.equal(p.applied!.status, "applied");
  assert.deepEqual(await readdir(join(root, "app")), ["a.js"], "no temporary file is left");
  const report = await readFile(join(output, "i1", "p1-report.md"), "utf8");
  assert.match(report, /\| Two items \| \*\*failed\*\* \| passed \| \*\*failed\*\* \| passed \|/);
  await assert.rejects(apply(), /already in your project/);
});
test("without the right approval nothing changes", async () => {
  for (const wrong of [null, true, "", "0000"]) await assert.rejects(apply(wrong), /approval does not belong/);
  p.status = "failed";
  await assert.rejects(apply(), /passed its tests/);
  assert.equal(await now(), BEFORE);
  assert.equal(p.applied, null);
});
test("a file that was edited after the test is not touched", async () => {
  await writeFile(file, `${BEFORE}// mine\n`);
  await assert.rejects(apply(), /changed after the test/);
  assert.equal(await now(), `${BEFORE}// mine\n`);
});
test("a fix that fails in the project is taken back", async () => {
  await apply(p.plan!.plan_id, async () => ({ ...phase("applied", "violated"), passed: false }));
  assert.equal(p.applied!.status, "rolled_back");
  assert.equal(await now(), BEFORE);
  await apply(p.plan!.plan_id, async () => { throw new Error("The app did not start"); });
  assert.equal(p.applied!.status, "rolled_back");
  assert.equal(await now(), BEFORE);
});
test("an edit made while the tests run is kept", async () => {
  await apply(p.plan!.plan_id, async () => { await writeFile(file, "mine\n"); throw new Error("stopped"); });
  assert.equal(p.applied!.status, "failed");
  assert.equal(await now(), "mine\n");
  assert.equal(await readFile(join(output, "i1", "p1-original.txt"), "utf8"), BEFORE);
});
test("undo restores the original, but never overwrites later work", async () => {
  await apply();
  await writeFile(file, `${AFTER}// mine\n`);
  await assert.rejects(undoFix(inv, p, output, root), /edited after the fix/);
  await writeFile(file, AFTER);
  await undoFix(inv, p, output, root);
  assert.equal(await now(), BEFORE);
  assert.equal(p.applied!.status, "undone");
  await assert.rejects(undoFix(inv, p, output, root), /not in your project/);
});
test("a file with another encoding is refused", async () => {
  await writeFile(file, Buffer.from([0x61, 0x20, 0x3d, 0x20, 0x31, 0xe9]));
  await assert.rejects(applyChange(root, ["app"], p), /UTF-8/);
});
