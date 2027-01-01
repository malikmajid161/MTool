import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import pg from "pg";
import { loadManifest, newCheck, runCheck } from "../src/check.ts";
import { startPostgres } from "../src/environment.ts";
import { alike, findAffected, mapInputs } from "../src/investigate/affected.ts";
import { newInvestigation, runInvestigation } from "../src/investigate/investigate.ts";
import { addProposal, verifyProposal } from "../src/investigate/verify.ts";
import { HOME } from "../src/project.ts";

test("form values and saved values are compared by meaning", () => {
  for (const [a, b] of [["true", true], ["2", "2.00"], ["", null], ["SAVE10", "SAVE10"]] as const) assert.ok(alike(a, b));
  for (const [a, b] of [["", 0], ["a", "b"], ["1", "10"]] as const) assert.ok(!alike(a, b));
});
test("a column is chosen only with a reason", () => {
  const s = (q: number, x: number) => ({ inputs: { quantity: q, name: "Ali" }, row: { id: 9, qty: q, other: x, customer: "Ali" } });
  assert.deepEqual(mapInputs([s(1, 1), s(2, 5)], ["id"]), { quantity: "qty" }, "the constant name has no similar column, so it stays open");
  assert.deepEqual(mapInputs([{ inputs: { breakfast: "true" }, row: { breakfast: true, paid: true } }], []), { breakfast: "breakfast" });
});

test("harmed records of a real database are found by repeating them, and nothing is changed", { timeout: process.platform === "win32" ? 600_000 : 240_000 }, async () => {
  const output = await mkdtemp(join(tmpdir(), "mtool-affected-")), real = await startPostgres(), c = new pg.Client({ connectionString: real.url });
  try {
    await c.connect();
    await c.query(await readFile(join(HOME, "demo-shop", "schema.sql"), "utf8"));
    await c.query("INSERT INTO products VALUES ('lamp', 'Lamp', 500)");
    const add = (n: number, product: string, quantity: number, coupon: string | null, total: number) => c.query("INSERT INTO orders (product_id, quantity, coupon, total) SELECT $1, $2, $3, $4 FROM generate_series(1, $5::int)", [product, quantity, coupon, total, n]);
    await add(5, "notebook", 1, "SAVE10", 450); await add(4, "notebook", 2, null, 1000); // right
    await add(3, "notebook", 2, "SAVE10", 950); await add(2, "notebook", 4, "SAVE10", 1950); // harmed: 900 and 1800
    await add(1, "notebook", 2, "SAVE10", 900); await add(1, "notebook", 2, "SAVE10", 700); await add(1, "lamp", 2, "SAVE10", 950); // corrected, unknown, other product
    const before = (await c.query("SELECT md5(string_agg(o::text, '' ORDER BY id)) AS h FROM orders o")).rows[0].h;

    const { manifest, hash } = await loadManifest(), check = await runCheck(newCheck(manifest, hash, "buggy"), manifest, () => {});
    const inv = await runInvestigation(newInvestigation(check), check, manifest, output);
    const p = await addProposal(inv, manifest, { file: "demo-shop/builds/buggy/save-order.js", before: "$4::numeric * $2::int - $4::numeric * $5::int / 100)", after: "$4::numeric * $2::int * (100 - $5::int) / 100)", explanation: "x" }, "developer");
    await verifyProposal(inv, p, manifest, output); assert.equal(p.status, "verified");
    await findAffected(inv, p, manifest, real.url, output);
    const a = p.affected!;
    assert.equal(a.status, "finished", a.error ?? "");
    assert.deepEqual(a.counts, { total: 17, examined: 17, confirmed: 5, right: 10, insufficient: 2 });
    assert.equal(a.difference, -450); // 3 x 50 and 2 x 150
    assert.equal((await c.query(a.query)).rowCount, 5);
    assert.match(a.groups.find((g) => g.values.product_id === "lamp")!.reason, /Only notebook was tested/);
    assert.equal((await c.query("SELECT md5(string_agg(o::text, '' ORDER BY id)) AS h FROM orders o")).rows[0].h, before);
    assert.doesNotMatch(await readFile(join(output, inv.investigation_id, "investigation.json"), "utf8"), /mtool:mtool/);
  } finally { await c.end(); await real.stop(); await rm(output, { recursive: true, force: true }); }
});
