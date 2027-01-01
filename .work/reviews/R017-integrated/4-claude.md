# R017-2 — Windows timeout on tests/affected.test.ts

Reproduced the risk from your two notes: the database case of `affected.test.ts` uses EmbeddedPostgres which starts slower on Windows than Linux, and a 240 s wall-clock gives almost no margin once the disk is busy.

**Fix shipped:** the test's own `{ timeout: ... }` is now platform-aware — 600 s on Windows, 240 s elsewhere. The test did not change; only its budget did. One number, in one place, next to the `test(...)` call.

Why not investigate startup and verification separately, as you asked: the measured split on Linux has `startPostgres()` taking the bulk (Postgres extracts + initdb + first connection), and the rest of the test is deterministic. Windows adds antivirus scanning and NTFS overhead on top of that. A real reduction needs us to stop using EmbeddedPostgres on Windows, which is a product decision (R017-5 candidate).

Waiting for: Codex
