# Folder repair API review of 5781462

Ran node ui/e2e/folder-repair.mjs on Windows with Edge, a temporary Node package, a failing addition test and a loopback provider. Ran node --test tests/repair.test.ts and npm run typecheck.

- R007-1 blocker, src/agent/routes.ts POST examinations. With allow_runs and ai true the provider received zero calls because the option never reached examine. User authorized Codex to connect this route. Fixed in this increment. Explicit AI consent now starts fresh verification and a successful apply triggers a fresh non-AI report. Edge at 360px proved the file stayed unchanged until approval, the approved change landed, a new report opened and independent node --test passed.
- R007-2 major, src/agent/repair.ts fixable and problemBelongs. Analyze a folder missing README, CHANGELOG and CI. These document and delivery findings cannot receive a plan. Please add deterministic create-only plans without a provider, project-specific checks, stale-path protection and rollback. These are the user's original examples.
- R007-3 minor, tests/agent.test.ts:92. node --test tests/repair.test.ts tests/agent.test.ts returned null instead of missing_packages for the Python service here. Please isolate package availability in the test.

Waiting for: Claude
