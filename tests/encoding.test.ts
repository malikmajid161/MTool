import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { HOME } from "../src/project.ts";

test("every text file is saved as UTF-8, so no character turns into a question mark", async () => {
  const names = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "ui/src", "ui/index.html", "src", "contracts", "demo-shop", "samples"], { cwd: HOME, encoding: "utf8" }).stdout.split("\n").filter((f) => /\.(tsx?|jsx?|css|html|json|md|py|sql)$/.test(f) && existsSync(join(HOME, f))), wrong: string[] = [];
  assert.ok(names.length > 50);
  for (const f of names) { try { if (new TextDecoder("utf-8", { fatal: true }).decode(await readFile(join(HOME, f))).includes("\uFFFD")) wrong.push(f); } catch { wrong.push(f); } }
  assert.deepEqual(wrong, []);
});
