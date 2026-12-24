import { test } from "node:test";
import assert from "node:assert/strict";
import { Jobs } from "../src/jobs.ts";

test("single-flight: a second heavy job (incl. cleanup) is refused 409 while one runs; slot frees after", async () => {
  const jobs = new Jobs();
  let release!: () => void;
  const inflight = jobs.run("examination", "e1", () => new Promise<void>((r) => { release = r; }));
  // while e1 holds the slot, a cleanup must be refused with 409 busy — not run concurrently
  await assert.rejects(
    () => jobs.run("cleanup", "/tmp/x", async () => "moved"),
    (err: any) => err?.status === 409 && /still working/i.test(err.message),
    "cleanup must be refused while an examination runs",
  );
  release(); await inflight;
  // slot is free now: cleanup runs
  const out = await jobs.run("cleanup", "/tmp/x", async () => "moved");
  assert.equal(out, "moved", "cleanup runs once the slot is free");
});
