import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseManifest } from "../src/manifest.ts";

const text = readFileSync(new URL("../mtool.manifest.json", import.meta.url), "utf8");

test("demo manifest is valid", () => assert.equal(parseManifest(text).builds.length, 2));
for (const path of ["app.start", "reset", "rule.left.field", "database.sql", "api.path", "link_field", "timeouts.settle_ms"]) {
  test(`1.4 missing ${path} is named`, () => {
    const m = JSON.parse(text);
    const keys = path.split(".");
    const last = keys.pop()!;
    delete keys.reduce((o, k) => o[k], m)[last];
    assert.throws(() => parseManifest(JSON.stringify(m)), (e: Error) => e.message.includes(path));
  });
}
test("1.4 a missing failing case is named", () => {
  const m = JSON.parse(text); m.cases.pop();
  assert.throws(() => parseManifest(JSON.stringify(m)), /failing/);
});
