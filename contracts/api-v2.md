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

## Project agent

Types: `contracts/examination.ts`. Examples with real data: `contracts/examples/examination-broken.json`, and `examination-fixed.json` after the repair.

| Route | Body | Answer | Errors |
| --- | --- | --- | --- |
| `POST /api/examinations` | `{"folder":"C:\\shop","allow_runs":false,"fresh":false}` | `202 {"examination_id":"..."}` | `400 invalid_folder`, `409 busy` |
| `GET /api/examinations` | none | `200 ExaminationListItem[]` | |
| `GET /api/examinations/:id` | none | `200 Examination`, also while it runs | `404 not_found` |
| `GET /api/examinations/:id/events` | none | event stream of `ExaminationEvent`. Reload the examination at each event | `404 not_found` |
| `POST /api/examinations/:id/fixes` | `{"step_id","problem_id","file","before","after"}` | `200 FixPlan`. Proves the change in a copy; the folder is untouched | `400 bad_change`, `404`, `409 cannot_test`, `409 busy` |
| `POST /api/examinations/:id/fixes/:fid/apply` | `{"plan_id":"..."}` | `200 AppliedFix`. Applies to the folder, retests, rolls back if the problem stays | `400 not_verified`, `400 not_approved`, `409 file_changed` |
| `POST /api/examinations/:id/fixes/:fid/undo` | `{}` | `200 AppliedFix` | `409 not_applied`, `409 file_changed` |
| `POST /api/examinations/:id/stop` | `{}` | `200 {}`. The step that runs now is finished first | `409 not_running` |

- Any folder works. It does not have to be the active project, and it needs no manifest and no PostgreSQL.
- Without `allow_runs` the code is only read, and steps that need to run are `skipped`. Show one clear button: "Run the project's tests and page as well". Everything then runs in a copy without `.env` files, keys and databases.
- Show the steps as a list that fills up. `why` says why the agent chose a step. `reused` is good news: nothing changed, so it cost no time. `blocked` is not a failure of the project. Show `message`, it says what is missing.
- `problems` is sorted. Show the first one large. `proof` `ran` and `read` must look different, because only the first was seen happening. `state` `returned` deserves the strongest mark.
- `fixed` is the reward for the user. Show it at the top when it is not empty.
- `risks` shows files where several signs meet.
- Never write that a project is free of mistakes. Show `limits`.
- A fixable problem has a `place`. Offer "Prepare a fix" → show the returned `FixPlan` (its `before`/`after` count and `caused`), and only if `verified` show an "Apply" button that sends `plan_id`. Never apply without the user pressing it. `FixPlan` and `AppliedFix` are in `src/agent/fix.ts`.

## Toolbox

Types: `contracts/toolbox.ts`. All 30 tools have the same form, so one form component and one result component serve all of them.

| Route | Body | Answer | Errors |
| --- | --- | --- | --- |
| `GET /api/toolbox` | none | `200 ToolInfo[]`, in the order of the list of 30 | |
| `POST /api/toolbox/:id/install` | `{}` | `202 {"run_id":"..."}` | `400 not_installable`, `409 busy` |
| `POST /api/toolbox/:id/runs` | `{"inputs":{"url":"..."},"title":"optional"}` | `202 {"run_id":"..."}` | `400 invalid_inputs`, `404 not_found`, `409 needs_install`, `409 missing`, `409 busy` |
| `GET /api/tool-runs` | none | `200 ToolRunListItem[]` | |
| `GET /api/tool-runs/:id` | none | `200 ToolRun` | `404 not_found` |
| `GET /api/tool-runs/:id/events` | none | event stream of `ToolEvent` | `404 not_found` |
| `GET /api/tool-runs/:id/files/:name` | none | A file named in `files`. A `.png` can be shown, others are downloads | `404 not_found` |
| `GET /api/tool-sessions` | none | `200 ToolSession[]`: servers that are open now | |
| `POST /api/tool-sessions/:id/stop` | `{}` | `200 {}` | `404 not_found` |
| `GET /api/project-checks` | none | `200 {"checks":ProjectCheck[],"unreadable":[{"file","message"}]}` | |
| `POST /api/project-checks` | `NewProjectCheck` | `201 ProjectCheck`, saved in `mtool-checks/` of the project | `400 invalid_check`, `409 check_exists` |
| `PUT /api/project-checks/:id` | `NewProjectCheck` | `200 ProjectCheck` | `400 invalid_check`, `404 not_found` |
| `POST /api/project-checks/:id/runs` | `{}` | `202 {"run_id":"..."}`, a `ToolRun` with `steps` | `404 not_found`, `409 busy` |

- Build the form from `ToolInfo.fields`. Send every value as text. Clear `secret` fields after sending. They are never stored or returned.
- `state` `needs_install`: show `message`, `install.packages` and a button. `missing`: show `message`, it says what the user has to do.
- `serves: true`: the result has `session.url` while the server runs. Offer "Open" and "Stop". `session` is `null` after it was stopped.
- `outcome` `info` means that nothing was judged. Do not show it as passed.
- In a project check, `keep` names a value of a step, such as `{"order_id":"order.id"}`. A later step writes `{{order_id}}`. Possible paths are the keys of `values` of an earlier run. A key or password is written as `{{env.NAME}}` and comes from the project's `.env`.
- `POST` bodies may contain `project_id`. A different project answers `409 other_project`.

## Projects and setup (X5)

Types: `contracts/setup.ts`.

| Route | Body | Answer | Errors |
| --- | --- | --- | --- |
| `GET /api/projects` | none | `200 KnownProject[]`, last opened first | |
| `GET /api/folders?path=...` | none | `200 FolderList`. Without `path`: the home folder | `400 invalid_folder` |
| `POST /api/projects/inspect` | `{"folder":"C:\\shop"}` | `200 ProjectInspection`. Reads only | `400 invalid_folder` |
| `POST /api/projects/open` | `{"folder":"..."}` | `202 {"project_id":"..."}` | `400 not_set_up`, `400 cannot_switch`, `409 busy` |
| `POST /api/setups` | `{"folder":"..."}` | `202 {"setup_id":"..."}` | `400 invalid_folder`, `409 busy` |
| `GET /api/setups/:id` | none | `200 Setup` | `404 not_found` |
| `GET /api/setups/:id/events` | none | event stream of `SetupEvent` | `404 not_found` |
| `POST /api/setups/:id/answer` | `{"question_id":"q1","answer":"yes"}` | `200 {}` | `400 invalid_answer`, `409 no_question`, `409 other_question` |
| `POST /api/setups/:id/stop` | `{}` | `200 {}` | `409 no_question` |

- A web page cannot learn the full path of a folder from the browser's own picker. Build the picker from `/api/folders`, or let the user type the path.
- A folder that holds several projects answers with `projects`. Show them as choices with their reason, and inspect the chosen one. Do not tell the user to write a manifest by hand.
- The setup is a talk: show `log`, then `question`. `yes_no` needs two buttons. Never answer "Run them?" for the user: this is the permission to run the commands of the project. The commands stand in `log` directly before it.
- After `projects/open`, Mtool starts again for the other project at the same address. Ask `GET /api/project` every half second until `project_id` is the new one, then reload the page. If the old one comes back after about ten seconds, the project could not start.
- `cannot_switch`: Mtool was started with `npm run serve`. Only `npm start` can switch.

## Harmed records

| Route | Body | Answer | Errors |
| --- | --- | --- | --- |
| `POST /api/investigations/:id/proposals/:pid/affected` | `{"connection":"postgres://..."}`, or `{}` for `DATABASE_URL` in the project's `.env` | `202 {}`. The result appears in `proposal.affected`. Progress: the events of the investigation | `400 not_verified`, `400 no_connection`, `409 busy` |

- The connection is used once and never stored. Use a password field and clear it.
- Say before the start that Mtool only reads this database. Show `confirmed`, `right` and `insufficient` with equal honesty: `insufficient` means that nobody knows, not that the record is fine.
- There is no button that corrects records. That decision belongs to the people responsible for the data.

## Watching the project

| Route | Body | Answer | Errors |
| --- | --- | --- | --- |
| `GET /api/project` | none | now also `project_id` and `folder` | |
| `GET /api/watch` | none | `200 WatchState` | |
| `POST /api/watch` | `{"active":true,"build":"...","project_id":"..."}` or `{"active":false}` | `200 WatchState` | `400 unknown_build`, `409 other_project` |

- The server watches the folder of the tested project itself. It continues when the page is closed. Two folders with the same settings have different `project_id`.
- `POST /api/checks` accepts `project_id` as well and answers `409 other_project`.

## Examples

`tool-*.json` are real results of the tools on a small sample project.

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
