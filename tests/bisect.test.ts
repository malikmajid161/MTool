import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findBreakingCommit } from "../src/agent/bisect.ts";
import { findProgram } from "../src/toolbox/install.ts";

test("finds the commit where the project's own check started failing", { timeout: 60_000 }, async (t) => {
  if (!findProgram(["make"])) return t.skip("make is not installed here");
  const d = await mkdtemp(join(tmpdir(), "mtool-bisect-"));
  const git = (...a: string[]) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8" });
  const commit = (m: string) => git("-c", "user.email=a@b", "-c", "user.name=Dev", "commit", "-qm", m);
  git("init", "-q");
  await writeFile(join(d, "calc.sh"), '#!/bin/sh\n[ "$(cat value.txt)" = "ok" ]\n');
  await writeFile(join(d, "value.txt"), "ok\n");
  await writeFile(join(d, "Makefile"), "test:\n\tsh calc.sh\n");
  git("add", "-A"); commit("c1 passing");
  await writeFile(join(d, "readme.md"), "x\n"); git("add", "-A"); commit("c2 unrelated");
  await writeFile(join(d, "value.txt"), "broken\n"); git("add", "-A"); commit("c3 breaks the test");
  await writeFile(join(d, "readme.md"), "y\n"); git("add", "-A"); commit("c4 after break");
  const { result, note } = await findBreakingCommit(d, ["make", "test"], ".", 12);
  assert.ok(result, `found the breaking commit: ${note}`);
  assert.equal(result!.summary, "c3 breaks the test");
  assert.ok(result!.last_good, "a last-good commit is reported");
  await rm(d, { recursive: true, force: true });
});

test("reports nothing to trace when the check already passes at HEAD", { timeout: 60_000 }, async (t) => {
  if (!findProgram(["make"])) return t.skip("make is not installed here");
  const d = await mkdtemp(join(tmpdir(), "mtool-bisect2-"));
  const git = (...a: string[]) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8" });
  git("init", "-q");
  await writeFile(join(d, "Makefile"), "test:\n\ttrue\n");
  git("add", "-A"); git("-c", "user.email=a@b", "-c", "user.name=Dev", "commit", "-qm", "ok");
  await writeFile(join(d, "x.txt"), "1\n"); git("add", "-A"); git("-c", "user.email=a@b", "-c", "user.name=Dev", "commit", "-qm", "two");
  const { result, note } = await findBreakingCommit(d, ["make", "test"], ".", 12);
  assert.equal(result, null);
  assert.match(note, /passes/);
  await rm(d, { recursive: true, force: true });
});
