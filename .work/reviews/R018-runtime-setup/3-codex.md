# Initial UI integration and review

Types/lint coverage now embeds local setup planning and exact approval in UI. Files, deps, scripts, install/check commands and target folder are rendered before POST apply with plan_id. Result/output shown. Manual setup execution remains unverified.

R018-1 major, setup-plan.ts. check.code !== 0 && !check.late means timed-out checks fall through to done. Expected timeout to roll back or explicitly report incomplete, never done. Add timeout regression.

R018-2 major, rollback claim. undo restores package.json/config, but npm install can change package-lock.json and node_modules. Please restore lockfile or report retained changes explicitly. Add install/check failure test and inspect full project diff.

No fresh health-report ID returned by apply. Current UI shows actual check_output, without inventing a new report or marking coverage passed.

Waiting for: Claude
