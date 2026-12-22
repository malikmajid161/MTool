import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../src/analyze.ts";
import { emptyRun } from "../src/evidence.ts";
import type { Run, StageRule, RunId, Scalar } from "../contracts/evidence.ts";

const rules: StageRule[] = [
  { id: "api-correct", statement: "API is correct.", left: { source: "expected", field: "total" }, right: { source: "api", field: "confirmed_total" } },
  { id: "saved", statement: "Saved equals confirmed.", left: { source: "api", field: "confirmed_total" }, right: { source: "database", field: "saved_total" } },
  { id: "shown", statement: "Shown equals confirmed.", left: { source: "api", field: "confirmed_total" }, right: { source: "browser", field: "displayed_total" } },
];
const kinds = { order_id: "identity", created_at: "time" } as const;

interface Values { shown?: Scalar; confirmed?: Scalar; saved?: Scalar; browserId?: string; row?: boolean; at?: string; expected?: Scalar }
function run(id: RunId, v: Values): Run {
  const r = emptyRun(id, id === "failing" ? "failing" : "working", id, {});
  r.expected = v.expected === undefined ? {} : { total: v.expected };
  const oid = `uuid-${id}`;
  r.browser = { ...r.browser, captured: true, outcome: "Order placed", fields: { order_id: v.browserId ?? oid, displayed_total: v.shown ?? v.confirmed ?? null } };
  r.api = { ...r.api, captured: true, status: 201, fields: { order_id: oid, confirmed_total: v.confirmed ?? null } };
  const row = v.row === false ? null : { order_id: oid, saved_total: v.saved ?? null, created_at: v.at ?? id };
  r.database = { ...r.database, captured: true, readings: [{ observed_at: "t", row }], fields: row ?? {} };
  return r;
}
const good = (id: RunId) => run(id, { confirmed: 450, saved: "450.00" });
const go = (a: Run, b: Run, f: Run) => analyze([a, b, f], rules.filter((x) => x.id !== "api-correct" || f.expected.total !== undefined), "saved", kinds);

test("4.2 violation is observed at the database and quotes both raw values", () => {
  const r = go(good("working-1"), good("working-2"), run("failing", { confirmed: 900, saved: "950.00" }));
  assert.equal(r.verdict, "VIOLATION");
  assert.equal(r.violation?.observed_at, "database");
  assert.equal(r.violation?.left, 900);
  assert.equal(r.violation?.right, "950.00");
  assert.match(r.violation!.limit, /not investigated/);
});
const goodE = (id: RunId) => run(id, { confirmed: 450, saved: "450.00", shown: "450.00", expected: 450 });
test("stage: a wrong API total is first seen at the API, even when the database is right", () => {
  const r = go(goodE("working-1"), goodE("working-2"), run("failing", { confirmed: 950, saved: "900.00", shown: "950.00", expected: 900 }));
  assert.equal(r.violation?.observed_at, "api");
  assert.equal(r.violation?.left_label, "expected total");
  assert.deepEqual([r.violation?.left, r.violation?.right], [900, 950]);
});
test("stage: a wrong screen is first seen at the browser", () => {
  const f = run("failing", { confirmed: 900, saved: "900.00", shown: "1000.00", expected: 900 });
  const r = go(goodE("working-1"), goodE("working-2"), f);
  assert.equal(r.violation?.observed_at, "browser");
  assert.equal(f.rule.outcome, "held");
  assert.deepEqual(f.stage_results.map((x) => x.outcome), ["held", "held", "violated"]);
});
test("stage: an early violation counts even when later evidence is missing", () => {
  const f = run("failing", { confirmed: 950, saved: "950.00", expected: 900 });
  f.browser.fields.displayed_total = null;
  assert.equal(go(goodE("working-1"), goodE("working-2"), f).violation?.observed_at, "api");
});
test("stage: missing evidence before any violation is inconclusive", () => {
  const f = run("failing", { confirmed: 900, saved: "900.00", expected: 900 });
  f.browser.fields.displayed_total = null;
  assert.equal(go(goodE("working-1"), goodE("working-2"), f).verdict, "INCONCLUSIVE");
});
test("6.2 equal amounts in different formats hold the rule", () => {
  assert.equal(go(good("working-1"), good("working-2"), run("failing", { confirmed: 900, saved: "900.00" })).verdict, "PASS");
});
test("4.3 natural difference is reported even when the rule holds", () => {
  const r = go(good("working-1"), good("working-2"), run("failing", { confirmed: 900, saved: "900.00" }));
  assert.deepEqual(r.first_raw_difference, { stage: "browser", field: "displayed_total", working: 450, failing: 900 });
});
test("3.2 IDs become labels in the comparison and stay raw in the run", () => {
  const f = good("failing");
  const r = go(good("working-1"), good("working-2"), f);
  const ids = r.comparison.filter((c) => c.field === "order_id");
  assert.equal(ids.length, 3);
  for (const c of ids) assert.deepEqual(Object.values(c.values), ["order_1", "order_1", "order_1"]);
  assert.equal(f.api.fields.order_id, "uuid-failing");
});
test("3.3 varying time is flagged and does not block a pass", () => {
  const r = go(good("working-1"), good("working-2"), good("failing"));
  assert.equal(r.comparison.find((c) => c.field === "created_at")?.varies_between_working_runs, true);
  assert.equal(r.verdict, "PASS");
});
test("3.4 a result that varies between working runs is unstable, with both values kept", () => {
  const r = go(good("working-1"), run("working-2", { confirmed: 470, saved: "470.00" }), run("failing", { confirmed: 900, saved: "950.00" }));
  assert.equal(r.verdict, "UNSTABLE");
  assert.match(r.summary, /450/); assert.match(r.summary, /470/);
  assert.equal(r.violation, null);
});
test("4.4 missing row is a violation", () => {
  const r = go(good("working-1"), good("working-2"), run("failing", { confirmed: 900, row: false }));
  assert.equal(r.verdict, "VIOLATION");
  assert.match(r.violation!.message, /order not saved/);
});
test("2.4 a late change is said in the violation", () => {
  const f = run("failing", { confirmed: 900, saved: "1000.00" });
  f.database.readings = [{ observed_at: "a", row: { saved_total: "900.00" } }, { observed_at: "b", row: { saved_total: "1000.00" } }];
  f.database.changed_after_first_reading = true;
  assert.match(go(good("working-1"), good("working-2"), f).violation!.message, /first held 900.00/);
});
test("4.5 broken working case", () => {
  const bad = (id: RunId) => run(id, { confirmed: 450, saved: "500.00" });
  assert.equal(go(bad("working-1"), bad("working-2"), good("failing")).verdict, "BASELINE_FAILED");
});
test("4.6 missing confirmed total is inconclusive and named", () => {
  const r = go(good("working-1"), good("working-2"), run("failing", { saved: "950.00" }));
  assert.equal(r.verdict, "INCONCLUSIVE");
  assert.match(r.summary, /confirmed_total/);
});
test("2.7 different order IDs in browser and API are inconclusive", () => {
  const r = go(good("working-1"), good("working-2"), run("failing", { confirmed: 900, saved: "950.00", browserId: "other" }));
  assert.equal(r.verdict, "INCONCLUSIVE");
  assert.match(r.summary, /order_id/);
});
test("property: the rule never confuses format with value", () => {
  for (let i = 0; i < 500; i++) {
    const cents = Math.floor(Math.random() * 1e9), delta = i % 2 ? 1 : 0;
    const r = go(good("working-1"), good("working-2"), run("failing", { confirmed: cents / 100, saved: ((cents + delta) / 100).toFixed(2) }));
    assert.equal(r.verdict, delta ? "VIOLATION" : "PASS", String(cents));
  }
});
