import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Note: the "a stray background rejection does not kill the process" behaviour cannot be asserted inside
// node:test — the test runner installs its own unhandledRejection listener and fails the run on any such
// event, regardless of our guard. It is verified out-of-harness. Here we assert the testable invariant:
// the guards are installed while serving and fully removed on close (no listener leak across servers).
test("serve installs process-level crash guards and removes them on close", async () => {
  const { startServer } = await import("../src/server.ts");
  const baseRej = process.listenerCount("unhandledRejection");
  const baseExc = process.listenerCount("uncaughtException");
  const s = await startServer(0, { output: join(tmpdir(), "mt-resil-" + Date.now()) });
  try {
    assert.ok(process.listenerCount("unhandledRejection") > baseRej, "a rejection guard is installed while serving");
    assert.ok(process.listenerCount("uncaughtException") > baseExc, "an exception guard is installed while serving");
    const res = await fetch(`${s.url}/api/project`);
    assert.ok(res.status < 500, `server answers (got ${res.status})`);
  } finally {
    await s.close();
  }
  assert.equal(process.listenerCount("unhandledRejection"), baseRej, "rejection guard removed on close (no leak)");
  assert.equal(process.listenerCount("uncaughtException"), baseExc, "exception guard removed on close (no leak)");
});
