# Mtool local API: investigations and recipes

Adds to `contracts/api.md`. The same base URL, error format and access rules apply. Types: `contracts/investigation.ts`.

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/investigations` | none | `200 InvestigationListItem[]`, newest first | |
| `POST /api/investigations` | `{"check_id":"..."}` | `202 {"investigation_id":"..."}` | `400 no_violation`, `404 not_found`, `409 busy` |
| `GET /api/investigations/:id` | none | `200 Investigation` | `404 not_found` |
| `GET /api/investigations/:id/events` | none | Server-Sent Events, one `InvestigationEvent` per message | `404 not_found` |
| `POST /api/investigations/:id/proposals` | `NewProposal` | `201 Proposal` | `400 invalid_change` |
| `POST /api/investigations/:id/ask-ai` | `{}` | `202 {}` | `400 ai_off`, `409 busy` |
| `POST /api/investigations/:id/proposals/:pid/run` | `{}` | `202 {}` | `404 not_found`, `409 busy` |
| `POST /api/investigations/:id/proposals/:pid/apply` | `{"plan_id":"..."}` | `202 {}` | `400 not_verified`, `400 not_approved`, `409 already_applied`, `409 file_changed`, `409 busy` |
| `POST /api/investigations/:id/proposals/:pid/undo` | `{}` | `200 Proposal` | `400 not_applied`, `409 file_changed`, `409 busy` |
| `GET /api/investigations/:id/proposals/:pid/report` | none | `200 text/markdown`, a download | `404 not_found` |
| `POST /api/investigations/:id/team` | `{"allow_runs":true}` | `202 {}` | `400 ai_off`, `400 not_allowed`, `400 no_code`, `409 busy` |
| `POST /api/investigations/:id/team/stop` | `{}` | `202 {}` | `400 not_running` |
| `GET /api/recipes` | none | `200 Recipe[]` | |
| `POST /api/recipes` | `{"investigation_id":"...","name":"..."}` | `201 Recipe` | `400 no_trigger`, `400 invalid_name`, `409 exists` |
| `POST /api/recipes/:recipe_id/runs` | `{"build":"fixed"}` | `200 RecipeRun`, after the run ends | `400 unknown_build`, `404 not_found`, `409 busy` |

- Checks, investigations, verifications and recipe runs share one slot. `409 busy` means that slot is in use.
- Testing a proposal never changes the project's own files. It runs in a temporary copy.
- Only `apply` changes the project. It needs the `plan_id` that the developer saw. Send it only after the developer presses the approval button for that plan. Never send it automatically.
- `409 file_changed` means that the file is no longer the tested one. Offer to test the change again.
- `apply` ends as `applied` or, when a test fails, as `rolled_back` with the original file back.
- `allow_runs` means that the developer agreed to run the team's changes in a temporary copy. It is not an approval to change the project.
- Show a proposal's code before offering to run it. The code runs on this computer.
- While `events` is open, reload the investigation on each message. Reload once more after `done`.

## Website checks

Types: `contracts/site.ts`.

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/site-checks` | none | `200 SiteCheckListItem[]`, newest first | |
| `POST /api/site-checks` | `NewSiteCheck` | `202 {"site_check_id":"..."}` | `400 invalid_url`, `400 not_allowed`, `400 invalid_flow`, `409 busy` |
| `GET /api/site-checks/:id` | none | `200 SiteCheck` | `404 not_found` |
| `GET /api/site-checks/:id/events` | none | Server-Sent Events, one `SiteEvent` per message | `404 not_found` |
| `GET /api/site-checks/:id/screenshots/:name` | none | `200 image/png` | `404 not_found` |

Values marked `secret` are never returned. Clear them from the form after sending.

## Health review

| Route | Body | Answer | Errors |
| --- | --- | --- | --- |
| `POST /api/health-reviews` | `{"allow_runs":true}` for the project, `{"repository":"https://github.com/owner/name"}` for GitHub. Optional: `"ai":true`, and `"allow_runs":true` for a repository | `202 {"review_id":"..."}` | `400 not_allowed`, `400 invalid_repository`, `400 ai_off`, `409 busy` |
| `GET /api/health-reviews` | none | `200 HealthListItem[]` | |
| `GET /api/health-reviews/:id` | none | `200 HealthReview` | `404 not_found` |
| `GET /api/health-reviews/:id/events` | none | event stream of `HealthEvent` | `404 not_found` |
| `GET /api/health-reviews/:id/report` | none | `200 text/markdown`, a download | `404 not_found` |

- Types: `contracts/health.ts`. A repository that cannot be copied ends as `status: "error"` with the reason in `error`.
- `allow_runs` for a repository installs its packages and runs its tests on this computer. Say so and leave it off by default.

## Examples

`contracts/examples/investigation-*.json` and `recipe-*.json` are real output of the demo shop. In `investigation-team.json` the experiments are real, but the agents' texts came from a test server, not from a real model.

| File | Shows |
| --- | --- |
| `investigation-localized.json` | Trigger, write and code are known. No change yet |
| `investigation-buggy-api.json`, `investigation-buggy-screen.json` | Code is a `mention` only |
| `investigation-plan.json` | A failed change, then a verified change whose plan waits for approval |
| `investigation-applied.json` | The approved fix is in the project and passed there |
| `investigation-team.json` | Two rounds of the agent team |
| `health-self.json`, `health-github.json` | Review of Mtool, and of a public repository that was only read |
| `recipe-verified.json`, `recipe-run-passed.json`, `recipe-run-failed.json` | A recipe and its runs |
