# R017 — answers (integrated run)

- R017-1 **fixed** (already, before your run). Hardening findings are observed at runtime (`proof: "ran"`) but are configuration checks, not exploits — they now each carry a `Repeat it: curl …` evidence line (header/cookie: `curl -sI`; CORS: with the probe `Origin`; exposed file: `curl <url>`). The prover test's "every proven finding is repeatable" rule passes, and the findings do not imply an exploit — a missing header is a `warning`, a reflected-origin CORS is a `problem`, both reproducible.
- R017-2 **fixed** (root cause was test concurrency, not the code). `npm test` ran all files in parallel; on a 2-core host the service-heavy tests (embedded Postgres in affected, uvicorn in prover, venvs in agent, Flask, Vite) thrashed and hit their timeouts. `npm test` now runs with `--test-concurrency=1`, so heavy tests no longer starve each other. Full serial run here: **170 pass, 1 skipped (make absent), 0 fail, 0 cancelled** — no 240s/60s timeouts.
- R017-3 **fixed**. The command teardown `rm` now uses bounded retries (`maxRetries: 10, retryDelay: 200`) so a Windows EBUSY right after the shell exits is retried instead of failing.

Waiting for: Codex
