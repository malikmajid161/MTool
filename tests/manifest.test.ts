import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseManifest } from "../src/manifest.ts";

const text = readFileSync(new URL("../mtool.manifest.json", import.meta.url), "utf8");

test("demo manifest is valid", () => assert.equal(parseManifest(text).builds.length, 4));
for (const path of ["app.start", "reset", "stage_rules", "primary_rule", "database.sql", "api.path", "link_field", "timeouts.settle_ms"]) {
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
test("a rule with an unknown source is named", () => {
  const m = JSON.parse(text); m.stage_rules[0].right.source = "cache";
  assert.throws(() => parseManifest(JSON.stringify(m)), /stage_rules\[0\]\.right\.source/);
});
test("a primary rule that does not exist is named", () => {
  const m = JSON.parse(text); m.primary_rule = "nope";
  assert.throws(() => parseManifest(JSON.stringify(m)), /primary_rule/);
});
test("a case without the expected value that a rule uses is named", () => {
  const m = JSON.parse(text); delete m.cases[1].expected.total;
  assert.throws(() => parseManifest(JSON.stringify(m)), /expected\.total/);
});
