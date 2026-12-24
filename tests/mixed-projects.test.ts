import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { survey } from "../src/agent/survey.ts";
import { understand } from "../src/agent/understand.ts";

// A user may point Mtool at a folder that holds more than one project. It must not crash and must not
// silently pretend the jumble is one coherent project — it decomposes into parts and reports honestly.
test("two projects in subfolders decompose into separate parts (no crash)", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-mix-"));
  await mkdir(join(root, "svc-b"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "project-a", version: "1.0.0", scripts: { test: "node --test" } }));
  await writeFile(join(root, "a.js"), "export const a = 1;\n");
  await writeFile(join(root, "svc-b", "app.py"), "from flask import Flask\napp = Flask(__name__)\n");
  await writeFile(join(root, "svc-b", "requirements.txt"), "flask\n");

  const u = await understand(root, await survey(root));
  const names = u.parts.map((p) => p.name);
  assert.ok(u.parts.length >= 2, `a multi-project folder yields >=2 parts, got ${u.parts.length}: ${names.join(", ")}`);
  assert.ok(u.services.some((s) => s.kind === "Python" || /flask/i.test(JSON.stringify(s))), "the Python service is detected as its own part");
  assert.ok(u.parts.some((p) => p.folder === "." ), "the root project is a part");
  assert.ok(u.parts.some((p) => p.folder.includes("svc-b")), "the subfolder project is a separate part");
});

test("a polyglot single directory does not crash and names multiple languages", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-poly-"));
  // Node + Python + TS markers all flat in one directory.
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "poly", version: "1.0.0" }));
  await writeFile(join(root, "index.js"), "console.log('a');\n");
  await writeFile(join(root, "main.py"), "print('b')\n");
  await writeFile(join(root, "mod.ts"), "export const x: number = 1;\n");
  const s = await survey(root);
  const u = await understand(root, s); // must not throw
  assert.ok(s.languages.length >= 2, `polyglot folder names >=2 languages, got ${s.languages.map((l) => l.name).join(", ")}`);
  assert.ok(Array.isArray(u.parts), "understand returns parts without crashing");
});
