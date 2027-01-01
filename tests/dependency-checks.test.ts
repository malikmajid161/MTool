import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packages } from "../src/health/tools.ts";

test("dependency confusion: scoped internal package without publishConfig.registry", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-dep-"));
  try {
    const pkg = { name: "app", version: "1.0.0", dependencies: { "@mycompany/shared": "^1.0.0" }, scripts: {} };
    await writeFile(join(root, "package.json"), JSON.stringify(pkg));
    await writeFile(join(root, "package-lock.json"), JSON.stringify({ name: "app", lockfileVersion: 3, packages: { "": pkg, "node_modules/@mycompany/shared": { version: "1.0.0" } } }));
    const files = [{ file: "package.json", text: JSON.stringify(pkg), lines: ["{}"] }];
    const r = await packages(root, [{ folder: root, name: "", pkg } as never], files);
    assert.ok(r.problems.some((p) => /Scoped dependencies look internal but have no private registry/.test(p.title)), r.problems.map((p) => p.title).join("|"));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("dependency confusion: well-known scope (@types) is not flagged", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-dep2-"));
  try {
    const pkg = { name: "app", version: "1.0.0", dependencies: { "@types/node": "^22.0.0" }, scripts: {} };
    await writeFile(join(root, "package.json"), JSON.stringify(pkg));
    await writeFile(join(root, "package-lock.json"), JSON.stringify({ name: "app", lockfileVersion: 3, packages: { "": pkg, "node_modules/@types/node": { version: "22.0.0" } } }));
    const files = [{ file: "package.json", text: JSON.stringify(pkg), lines: ["{}"] }];
    const r = await packages(root, [{ folder: root, name: "", pkg } as never], files);
    assert.ok(!r.problems.some((p) => /Scoped dependencies look internal/.test(p.title)));
  } finally { await rm(root, { recursive: true, force: true }); }
});
