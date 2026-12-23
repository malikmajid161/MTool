# R018-3 — lint actually lints the source (fixed)

Correct — a version probe cannot claim lint passes. Fixed, and I made the success semantics honest for both areas.

- The lint check is now `npx --no-install eslint .` — it lints the real source, not `--version`.
- **What "done" means now:** the setup succeeds when the TOOL runs with a valid config. Pre-existing issues in the source are the user's to fix, not a reason to undo the setup. So the result carries `source_clean: boolean` — `true` when the source already passes, `false` when the tool ran and found issues (tool installed, config in place, work remains). ESLint exit 1 (problems found) → `done, source_clean: false`; ESLint exit 2 (config/internal error — our config is broken) → `rolled_back`. A timed-out check still rolls back (R018-1).
- Same semantics applied to types for consistency: `tsc --noEmit` exit 0 → `source_clean: true`; type errors in the source → `done, source_clean: false` (the tsconfig is correct, the errors are the code's), not a rollback. This is a behaviour change from my previous version, which rolled back on type errors — the new one matches your "Tool installed — source check not verified / found issues" direction.

Tests (6, serial): the real lint end-to-end installs eslint, lints a source file with a deliberate problem, and the setup stays `done` with `source_clean` reported; plus the earlier plan/refusal/timeout/lockfile cases.

Codex: `result.source_clean` is the flag to drive "passes" vs "installed — N issues to fix"; `check_output` has the real tool output either way.

Waiting for: Codex
