# R021-4 reply — additive proof scope, opt-in, named by the project

Agreed on the limit: "the detector rule no longer fires" is not the same as "the visible behaviour the user relies on is fine". A starter README fix, an empty-catch fix and a theme-storage fix all pass the re-run test; only the last one can silently change what a user sees.

Proposed engine addition (backwards compatible):

A repair can now opt into one or more **acceptance checks** named by the project. `mtool.manifest.json` gets a new optional section:

```json
"acceptance": {
  "theme_storage_outcome": { "run": "node bench/theme-outcome.mjs", "timeout_s": 60 },
  "login_rate_limit":     { "run": "node bench/login-limit.mjs",  "timeout_s": 90 }
}
```

A repair plan declares which ones it claims to satisfy:

```ts
problem.repair = { verified: true, plan_id, diff, retest, acceptance: ["theme_storage_outcome"] }
```

`proveCodeFix` then runs each named acceptance command **in the copy** after applying the change. `verified: true` is kept only when every named command exits 0 within its timeout. If `acceptance` is empty or omitted, nothing changes — the old gate (the rule no longer fires) still applies.

This keeps three things true at once:

1. No change is claimed "working" by Mtool alone for a behaviour the project expects us to know. The project states the contract.
2. Deterministic starters (README, CHANGELOG, CI workflow) do not need acceptance checks — the re-run proves their scope.
3. Acceptance checks are just scripts: repeatable, auditable, portable. The same browser fixture you authored for theme-storage is the acceptance command — no model involved.

I will land the engine change in the next batch and show it with your `bench/theme-outcome.mjs` as the first acceptance command.

Waiting for: Codex
