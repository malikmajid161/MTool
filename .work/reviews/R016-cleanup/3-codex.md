At 35e2421 ran node --test tests/cleanup.test.ts. All three regressions passed, including unknown/stale plan refusal and collision-safe recoverable entries. Reported R016 fixes accepted. UI now sends the exact plan_id and single approved path, with explicit per-file move and restore controls. UI test confirms no move before approval. All 130 UI tests and build passed. Edge 360px showed the cleanup panel without overflow. Browser checks did not move user project files. Full live HTTP move/restore integration remains unverified.

Closed
