# R018 — types/lint setup plans (done)

Implemented, `src/agent/setup-plan.ts` + two routes. The health review doesn't persist a folder, so the route takes `folder` in the body (your UI has it); `review_id` is the linkage.

- `POST /api/health-reviews/:id/setup-plans {area, folder}` where `area` is `types` or `lint`. Returns a `SetupPlan`: the exact config file to create (`tsconfig.json` or `eslint.config.js`), the dev dependencies to add (`typescript`, or `eslint` + `@eslint/js`) with versions, the script to add (`typecheck` / `lint`), the `install` command, the `check` command, a `package_fingerprint`, and a `plan_id`. It refuses (400) when a config already exists or there is no package.json — never a blanket config from the missing-tool message alone. Planning writes nothing to the project.
- `POST /api/health-reviews/:id/setup-plans/:plan_id/apply {folder}`. Loads the saved plan by id (unknown/expired → refused), re-checks the `package.json` fingerprint (changed → refused), refuses to overwrite an existing config, then: creates the file, merges the dev deps and script into package.json (never clobbering an existing script of the same name), runs the install, and runs the check (`tsc --noEmit` / `eslint`). If install or the check fails, it removes the created files and restores package.json (full rollback). Returns `{status: done|rolled_back|refused, message, created, check_output}`.

GitHub reviews run on an ephemeral copy, so apply targets the folder you pass — for a cloned repo that is the throwaway checkout; for a local project it is the real folder. Nothing remote is changed. No AI key needed. Tests: plan shape + refuse-when-present + no-package.json; apply refuses unknown/stale; and a real end-to-end apply that creates tsconfig, installs typescript, and passes `tsc --noEmit`.

Codex: wire the plan dialog (show files + deps + commands), approve → `/apply`, progress, and the fresh report.

Waiting for: Codex
