import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memorySafetyChecks } from "../src/health/memory-safety.ts";

test("memorySafetyChecks is silent when no C/C++/Rust files are present", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-mem-"));
  try {
    await writeFile(join(root, "a.js"), "const x = 1;\n");
    const out = await memorySafetyChecks(root, [{ file: "a.js", text: "const x = 1;\n", lines: ["const x = 1;"] }]);
    assert.equal(out.length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});
