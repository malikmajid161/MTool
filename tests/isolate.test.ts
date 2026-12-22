import { test } from "node:test";
import assert from "node:assert/strict";
import { isolate } from "../src/investigate/isolate.ts";

const run = async (names: string[], fails: (kept: Set<string>) => boolean | null, known: [string[], boolean][] = []) => {
  const calls: string[] = [];
  const result = await isolate(names, known, async (kept) => { calls.push([...kept].sort().join("+") || "none"); const f = fails(new Set(kept)); return f === null ? "not_evaluated" : f ? "violated" : "held"; });
  return { ...result, calls };
};
test("two inputs that fail only together are both kept", async () => {
  const r = await run(["quantity", "coupon"], (k) => k.has("quantity") && k.has("coupon"));
  assert.deepEqual(r.kept?.sort(), ["coupon", "quantity"]);
});
test("one guilty input out of eight is found with few runs", async () => {
  const names = "abcdefgh".split("");
  const r = await run(names, (k) => k.has("f"));
  assert.deepEqual(r.kept, ["f"]);
  assert.ok(r.calls.length <= 12, String(r.calls.length));
});
test("a failure without any special input keeps nothing", async () => assert.deepEqual((await run(["a", "b"], () => true)).kept, []));
test("known results are not run again", async () => {
  const r = await run(["quantity", "coupon"], (k) => k.size === 2, [[["coupon"], false]]);
  assert.ok(!r.calls.includes("coupon"));
});
test("a run without an answer never narrows the result", async () => {
  const r = await run(["a", "b"], (k) => (k.size === 1 ? null : k.size === 2));
  assert.deepEqual(r.kept?.sort(), ["a", "b"]);
  assert.equal(r.minimal, false);
});
test("property: every result is a smallest failing set", async () => {
  for (let i = 0; i < 300; i++) {
    const names = "abcdefg".slice(0, 2 + (i % 6)).split("");
    const guilty = names.filter(() => Math.random() < 0.4);
    const r = await run(names, (k) => guilty.every((g) => k.has(g)));
    assert.deepEqual(r.kept?.sort(), guilty.sort());
    assert.equal(r.minimal, true);
  }
});
