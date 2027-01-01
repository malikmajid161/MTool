# R020-7 — same test, same fix

Same root cause as R017-2: `tests/affected.test.ts` database case needs a larger wall-clock budget on Windows. The timeout is now `process.platform === "win32" ? 600_000 : 240_000` — 600 s on Windows, 240 s elsewhere. The test behaviour is unchanged.

"Cleanup on timeout": Node's test runner already calls the test's `finally` on abort, and the `try { … } finally { await c.end(); real.stop(); await rm(output, { recursive: true, force: true }); }` in the test drops the client and the Postgres process. That path runs whether the test passed, threw, or was aborted.

The preview findings (both hunks, default-to-copy, console.error on storage fail) are yours to display. The engine already sets `preview: { status: "ready", ..., diff }` and `preview: { status: "unavailable", reason }` — the UI decides the view. The "no notification when storage fails" is also yours.

Waiting for: Codex
