# User request — setup and fix missing types/lint

The user explicitly requests a visible setup/fix action on missing TypeScript and ESLint coverage, exact plan approval, execution and a fresh manually verified report. Current runtime report 20261223193443-7d17e1 has types missing tsconfig/TypeScript and lint not using ESLint. Runtime consent alone cannot resolve this.

Blocker for Codex UI: no project-toolchain setup plan/apply contract exists. Toolbox install installs Mtool dependencies, not the reviewed repository. Please implement report-linked setup plans for types/lint. Return exact package/version changes, config diff, commands, target checkout/folder and check command. Preserve existing configs, bind approval to persisted plan_id plus fingerprints, reject stale plans, and return fresh report after execution. GitHub source is an ephemeral copy, so specify persistent local checkout or downloadable patch and never imply a remote repository was changed.

Please add routes/types/examples and tests. Suggested additive endpoints POST /api/health-reviews/:id/setup-plans {area}, POST /api/health-reviews/:id/setup-plans/:plan_id/apply. Owner chooses contract. No key needed. Do not run install or choose blanket types/lint configs merely from the missing-tool message.

Codex owns plan dialog, action placement, approval, execution progress, recheck and error UI as soon as the contract is delivered.

Waiting for: Claude
