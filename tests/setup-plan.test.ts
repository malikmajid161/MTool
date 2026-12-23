import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setupPlan, applySetupPlan } from "../src/agent/setup-plan.ts";

test("setup plan names the exact files, dev deps and commands; refuses when already set up", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-setup-")), out = join(dir, "_out");
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "x", type: "module" }));
  await mkdir(join(dir, "src"), { recursive: true });
  await writeFile(join(dir, "src", "a.ts"), "export const a: number = 1;\n");
  const t = await setupPlan(dir, "types", out);
  assert.ok("plan" in t, "a types plan was made");
  const plan = (t as { plan: import("../src/agent/setup-plan.ts").SetupPlan }).plan;
  assert.equal(plan.files[0]!.path, "tsconfig.json");
  assert.ok("typescript" in plan.dev_dependencies);
  assert.deepEqual(plan.check, ["npx", "--no-install", "tsc", "--noEmit"]);
  assert.match(plan.plan_id, /^[0-9a-f]{16}$/);
  const l = await setupPlan(dir, "lint", out);
  assert.ok("plan" in l && (l as { plan: import("../src/agent/setup-plan.ts").SetupPlan }).plan.files[0]!.path === "eslint.config.js");
  // refuse when a config already exists
  await writeFile(join(dir, "tsconfig.json"), "{}");
  const again = await setupPlan(dir, "types", out);
  assert.ok("blocked" in again && /already exists/.test((again as { blocked: string }).blocked));
  // nothing was written to the real folder by planning lint
  assert.ok(!existsSync(join(dir, "eslint.config.js")), "planning writes nothing");
  await rm(dir, { recursive: true, force: true });
});

test("apply refuses an unknown plan and a changed package.json", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-setup2-")), out = join(dir, "_out");
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "x", type: "module" }));
  const t = await setupPlan(dir, "types", out);
  const plan = (t as { plan: import("../src/agent/setup-plan.ts").SetupPlan }).plan;
  const unknown = await applySetupPlan(dir, "deadbeefdeadbeef", out);
  assert.equal(unknown.status, "refused");
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "x", type: "module", version: "9.9.9" })); // change it
  const stale = await applySetupPlan(dir, plan.plan_id, out);
  assert.equal(stale.status, "refused");
  assert.match(stale.message, /changed/);
  assert.ok(!existsSync(join(dir, "tsconfig.json")), "nothing created on a refused apply");
  await rm(dir, { recursive: true, force: true });
});

test("apply creates tsconfig, installs typescript, and the check passes end-to-end", { timeout: 180_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-setup3-")), out = join(dir, "_out");
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "x", private: true }));
  await mkdir(join(dir, "src"), { recursive: true });
  await writeFile(join(dir, "src", "a.ts"), "export const a: number = 1;\n");
  const plan = (await setupPlan(dir, "types", out) as { plan: import("../src/agent/setup-plan.ts").SetupPlan }).plan;
  const r = await applySetupPlan(dir, plan.plan_id, out);
  if (r.status === "rolled_back" && /install failed/.test(r.message)) return t.skip("npm install unavailable here");
  assert.equal(r.status, "done", `apply done: ${r.message}`);
  assert.ok(existsSync(join(dir, "tsconfig.json")), "tsconfig created");
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
  assert.ok(pkg.devDependencies?.typescript, "typescript added as a dev dependency");
  assert.equal(pkg.scripts?.typecheck, "tsc --noEmit", "typecheck script added");
  await rm(dir, { recursive: true, force: true });
});
