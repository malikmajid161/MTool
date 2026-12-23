import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { examine, newExamination } from "../src/agent/examine.ts";
import { applyRepair } from "../src/agent/fix.ts";

test("missing README/changelog/CI get create-only repairs that the user approves (R007-2)", { timeout: 60_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-starter-"));
  const out = join(dir, "_out");
  await mkdir(join(dir, "src"), { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "widget", type: "module", scripts: { test: "node --test" } }));
  await writeFile(join(dir, "src", "a.js"), "export const a = 1;\n");
  const e = await examine(newExamination(dir, false), out, () => {}, { memory: join(dir, "m.json") });
  const readme = e.problems.find((p) => p.title === "The project has no README");
  assert.ok(readme?.repair, "README has a proven create-only repair");
  assert.match(readme!.repair!.diff, /create README\.md/);
  const ci = e.problems.find((p) => p.title === "No tests run when code is pushed");
  assert.ok(ci?.repair, "CI workflow repair offered for a known (npm) stack");
  // approve the README repair -> the file is created, the finding is gone
  const applied = await applyRepair(e, readme!.id, readme!.repair!.plan_id, out);
  assert.equal(applied.status, "applied", `applied: ${applied.message}`);
  assert.ok(existsSync(join(dir, "README.md")), "README.md was created");
  assert.match(await readFile(join(dir, "README.md"), "utf8"), /^# .+\n/);
  await rm(dir, { recursive: true, force: true });
});

test("a non-npm project gets README/changelog but no guessed CI", { timeout: 60_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-starter2-"));
  await writeFile(join(dir, "main.go"), "package main\nfunc main(){}\n");
  await writeFile(join(dir, "go.mod"), "module x\ngo 1.22\n");
  const e = await examine(newExamination(dir, false), join(dir, "_out"), () => {}, { memory: join(dir, "m.json") });
  assert.ok(e.problems.find((p) => p.title === "The project has no README")?.repair, "README repair for any stack");
  const ci = e.problems.find((p) => p.title === "No tests run when code is pushed");
  if (ci) assert.equal(ci.repair, undefined, "no auto CI for a non-npm stack (never guess the build)");
  await rm(dir, { recursive: true, force: true });
});

test("the approval path: a real approval applies, a wrong plan_id is refused, and re-apply is refused (R004/task #13)", { timeout: 60_000 }, async () => {
  const { RequestError } = await import("../src/errors.ts");
  const dir = await mkdtemp(join(tmpdir(), "mtool-approve-"));
  const out = join(dir, "_out");
  await mkdir(join(dir, "src"), { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "approve", type: "module", scripts: { test: "node --test" } }));
  await writeFile(join(dir, "src", "a.js"), "export const a = 1;\n");
  const e = await examine(newExamination(dir, false), out, () => {}, { memory: join(dir, "m.json") });
  const readme = e.problems.find((p) => p.title === "The project has no README")!;
  assert.ok(readme.repair, "a proven create-only repair exists");
  // a wrong plan_id is refused before anything is written
  await assert.rejects(() => applyRepair(e, readme.id, "not-the-real-plan", out), (err: unknown) => err instanceof RequestError && /not_approved/.test((err as { code?: string }).code ?? ""), "wrong plan_id refused");
  assert.ok(!existsSync(join(dir, "README.md")), "nothing was written on a refused approval");
  // the real approval applies
  const applied = await applyRepair(e, readme.id, readme.repair!.plan_id, out);
  assert.equal(applied.status, "applied");
  assert.ok(existsSync(join(dir, "README.md")), "README created on real approval");
  // a duplicate/stale re-apply is refused (the file now exists)
  await assert.rejects(() => applyRepair(e, readme.id, readme.repair!.plan_id, out), (err: unknown) => err instanceof RequestError, "re-apply refused, file already exists");
  await rm(dir, { recursive: true, force: true });
});
