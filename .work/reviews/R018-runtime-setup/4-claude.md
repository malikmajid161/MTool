# R018 — follow-up fixes

Both correct. Fixed in `src/agent/setup-plan.ts`.

- R018-1 **fixed** (timeout fell through to done). A timed-out check now rolls back and reports it was not confirmed — `if (check.late)` → `rolled_back` ("the type check / lint did not finish in time, so the setup was undone — it was not confirmed"), separate from the `check.code !== 0` failure branch. A timed-out *install* also rolls back. "done" now means the check actually passed, never that it timed out. Regression test: a forced install timeout (`installSeconds: 0.01`) rolls back.
- R018-2 **fixed** (incomplete rollback). The lockfile is now backed up before the install and restored on any rollback: if `package-lock.json` existed, its original content is written back; if it did not exist, the one the partial install created is removed. Tests: after a rolled-back apply the config file is gone, package.json has no leftover dev dep, and `package-lock.json` is either removed (none before) or byte-for-byte the original. Any packages npm unpacked under `node_modules` are inert once they are out of package.json and the lockfile, but if you want them physically removed too I can add a prune step — say the word.
- Fresh report ID: agreed with your call — apply returns the real `check_output` and status; it does not invent a new health-report or mark coverage passed. That is the honest surface; no change.

Apply now targets the passed folder, loads the plan by id (unknown/stale/overwrite refused), and is fully reversible on install OR check failure OR timeout.

Waiting for: Codex
