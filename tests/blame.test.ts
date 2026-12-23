import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { blameLine } from "../src/agent/blame.ts";

test("blame names the commit, author and date that last changed a line", async () => {
  const d = await mkdtemp(join(tmpdir(), "mtool-blame-"));
  const git = (...a: string[]) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8" });
  git("init", "-q");
  await writeFile(join(d, "a.js"), "const x = 1;\nconst y = 2;\n");
  git("add", "-A"); git("-c", "user.email=a@b", "-c", "user.name=Alice", "commit", "-qm", "add a.js");
  const b = blameLine(d, "a.js", 2);
  assert.ok(b, "a committed line is blamed");
  assert.equal(b!.author, "Alice");
  assert.match(b!.commit, /^[0-9a-f]{7,12}$/);
  assert.match(b!.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(b!.summary, "add a.js");
  await rm(d, { recursive: true, force: true });
});

test("blame returns null for an uncommitted line and for a non-repo", async () => {
  const d = await mkdtemp(join(tmpdir(), "mtool-blame2-"));
  await writeFile(join(d, "a.js"), "x\n");
  assert.equal(blameLine(d, "a.js", 1), null, "not a git repo → null");
  const git = (...a: string[]) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8" });
  git("init", "-q");
  assert.equal(blameLine(d, "a.js", 1), null, "uncommitted line → null");
  await rm(d, { recursive: true, force: true });
});
