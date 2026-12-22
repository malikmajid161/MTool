import { test } from "node:test";
import assert from "node:assert/strict";
import { changedFields } from "../src/capture.ts";

test("changed fields include added, changed and removed fields only", () => {
  assert.deepEqual(changedFields({ a: 1, b: "x", c: null }, { a: 2, b: "x", d: true }), ["a", "c", "d"]);
  assert.deepEqual(changedFields({ a: 1, b: 2 }, null), ["a", "b"]);
  assert.deepEqual(changedFields({ a: 1 }, { a: 1 }), []);
});
