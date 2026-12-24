import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contextGraph, blastRadius } from "../src/agent/context-graph.ts";

async function project(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "mtool-ctx-"));
  for (const [rel, text] of Object.entries(files)) {
    const full = join(root, rel), d = full.slice(0, full.lastIndexOf("/"));
    await mkdir(d, { recursive: true });
    await writeFile(full, text);
  }
  return root;
}

test("JS: resolves relative imports to files, counts blast radius, finds orphan + external", async () => {
  const root = await project({
    "index.js": "import { a } from './core.js';\nimport _ from 'lodash';\nconsole.log(a);\n",
    "core.js": "export const a = 1;\n",
    "util.js": "export const unused = 2;\n", // nothing imports it → orphan
  });
  const g = await contextGraph(root);
  assert.ok(g.edges.some((e) => e.from === "index.js" && e.to === "core.js"), "index → core edge resolved");
  assert.ok(g.edges.find((e) => e.to === "core.js")!.line >= 1, "edge carries a line");
  assert.equal(blastRadius(g, "core.js"), 1, "core is imported by one file");
  assert.ok(g.externals.includes("lodash"), "a bare specifier is recorded as external, not an edge");
  assert.ok(g.orphans.includes("util.js"), "an unimported non-entry source file is an orphan");
  assert.ok(!g.orphans.includes("index.js"), "an entry file is never an orphan");
});

test("TS: transitive blast radius through a chain", async () => {
  const root = await project({
    "a.ts": "import { b } from './b.ts';\nexport const a = b;\n",
    "b.ts": "import { c } from './c.ts';\nexport const b = c;\n",
    "c.ts": "export const c = 3;\n",
  });
  const g = await contextGraph(root);
  assert.equal(blastRadius(g, "c.ts"), 2, "c is reached transitively by a and b");
  assert.equal(blastRadius(g, "b.ts"), 1, "b is reached by a only");
});

test("reports an import cycle without hanging", async () => {
  const root = await project({
    "x.ts": "import './y.ts';\nexport const x = 1;\n",
    "y.ts": "import './x.ts';\nexport const y = 1;\n",
  });
  const g = await contextGraph(root);
  assert.ok(g.cycles.length >= 1, "a cycle is reported");
  const loop = g.cycles[0]!.sort().join(",");
  assert.equal(loop, "x.ts,y.ts", "the cycle names both files in the loop");
});

test("Python: relative and package imports resolve; dynamic import is flagged not followed", async () => {
  const root = await project({
    "app.py": "from .models import User\nimport pkg.helpers\n__import__(name)\n",
    "models.py": "class User: pass\n",
    "pkg/__init__.py": "",
    "pkg/helpers.py": "def h(): pass\n",
  });
  const g = await contextGraph(root);
  assert.ok(g.edges.some((e) => e.from === "app.py" && e.to === "models.py"), "relative .models → models.py");
  assert.ok(g.edges.some((e) => e.from === "app.py" && e.to === "pkg/helpers.py"), "pkg.helpers → pkg/helpers.py");
  assert.ok(g.dynamic.some((d) => d.from === "app.py"), "__import__(variable) is flagged dynamic, never guessed");
});

test("an import that points inside but resolves nowhere is kept as unresolved, not dropped", async () => {
  const root = await project({ "m.ts": "import { g } from './gone.ts';\nexport const m = 1;\n" });
  const g = await contextGraph(root);
  assert.ok(g.unresolved.some((u) => u.from === "m.ts" && u.spec === "./gone.ts"), "a dangling relative import is surfaced");
  assert.equal(g.edges.length, 0, "no phantom edge is invented for it");
});
