import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { security } from "../src/health/tools.ts";

test("security() reports a secret that was committed to git and later removed", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-hist-"));
  try {
    execSync("git init -q -b main", { cwd: root });
    execSync("git config user.email test@example.com && git config user.name Test", { cwd: root, shell: "/bin/bash" });
    await writeFile(join(root, ".env"), 'AWS=AKIAIOSFODNN7EXAMPLE\n');
    execSync('git add . && git commit -qm "add env"', { cwd: root, shell: "/bin/bash" });
    execSync('git rm .env && git commit -qm "remove env"', { cwd: root });
    const r = await security(root, []);
    assert.ok(r.problems.some((p) => /committed to Git history/.test(p.title)), r.problems.map((p) => p.title).join("|"));
  } finally { await rm(root, { recursive: true, force: true }); }
});
