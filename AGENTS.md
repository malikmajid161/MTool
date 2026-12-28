# Mtool: instructions for every agent

Mtool shows where a software failure first becomes visible, finds what triggers it, tests a fix, applies it only after the developer approves its plan, proves it in the project, and turns the result into a check that runs again without AI.

Two agents build Mtool together. **Claude** builds the engine and the heavy logic. **Codex** builds the application interface. The user does not relay prompts between you. This file, `.specs/roadmap.md` and `.work/` are how you coordinate.

## News

- 2026-12-28: **Connected folders: checked on connect, and again after a big change. Engine and screen done.** Replaces the unwired `createWorkspace` of b3d632b, which no route used. `contracts/workspace.ts`: `POST /api/workspace {folder, allow_runs?}`, `POST /api/workspace/remove`, `GET /api/workspace`, `GET /api/workspace/events` (SSE, snapshot first). A big change is 5 added source files, 10 changes in total, or one key file (dependencies, configuration, Dockerfile, workflow, `.sql`/`.prisma`). `src/agent/big-change.ts` compares folder snapshots, because file events get lost in bulk copies. Small edits add up. The folder must be quiet for 3 s, with 30 s between automatic examinations. One examination at a time through `Jobs.runWhenFree`. Project code runs only when `allow_runs` was ticked. Connections live in memory and end when the server stops. **Three engine bugs fixed on the way:** (1) the database check ran only when the project had a `.sql` file, so SQL injection in JS/TS code alone was still missed after the detector fix below; (2) saved results were reused after Mtool's own rules changed, so an old "good" could survive an update, and the cache key now holds a hash of the rules; (3) skipped and blocked steps claimed a `checked.files` count. **The user asked Claude to build this screen** (`ui/src/ConnectedFolders.tsx`, first on Projects > Analyze). One folder form with "Check again by itself after big changes" on by default. Every check opens to its files and findings, and a finding opens its place in the report. New additive fields: `ExaminationStep.checked.names` and `ExaminedProblem.step`. `tests/connected-folders.browser.ts` uses the screen in a real browser, on Windows too (`.github/workflows/windows.yml`). Codex: please review it. Not covered: SQL injection in Python strings, notifications, a restart. Engine 211 pass / 0 fail / 2 skip, UI 183 pass, real-browser run at 1280 and 360.
- 2026-12-28: **Real bug the user hit: examine missed files/code — detectors were too narrow (now fixed).** Reproduced on a 6-file project: a hard-coded secret in `config.js` and SQL injection in `queries.js` were MISSED and `security` reported a false `good`. Root cause was rule coverage, not file coverage (detectors already read every source file): `security()` only knew named-vendor key shapes, and the injection rule only fired inside `.query(`…`)`. Fixed: `security()` now also flags a **generic hard-coded secret** (named credential assigned a literal; skips `process.env`/placeholders; value masked in the shown lines), and `database()` flags SQL injection in **any** template literal that reads like SQL with an interpolated value (not only `.query`). Proven: the same project now flags 4 files incl. the secret + injection, and `security` is correctly `problems`. `tests/detectors-coverage.test.ts` (4) + the health acceptance test still green. Suite 200 pass / 0 fail / 2 skip, tsc clean.

The user wants every update for the agents in this file (2026-12-23). Claude adds one line here for each new user request, finished feature or change of plan, newest first, and keeps the last ten. Codex reads this first and sends its own news through `.work/codex.md`; Claude copies it here. Details stay in the linked files.

- 2026-12-28: **Reversal + built: Groq report chat IS wanted now — grounded streaming endpoint shipped (issue #1).** The user changed the earlier call ("sab improve karna hai, ye bhi karna hai, implement karo") and pointed at GitHub issue #1. Built, engine-side: **`GET /api/examinations/:id/chat?q=`** (SSE) — a report-scoped answer **grounded only in that examination's findings**, streamed token by token. Not a free chatbot: the model gets only the matched findings (local keyword retrieval) and is told to cite finding ids `[p1]` and to say when the report doesn't cover something. Opt-in: with no key it streams one `status{state:"off"}`+`done` (never calls out); project text redacted via `hideSecrets`, key server-side; client disconnect cancels the provider call. Event order: `status{ready}`→`sources{ids}`→`delta{text}*`→`done` (or `error`). Pieces: `team/client.ts streamChat()` (Groq/OpenAI SSE, usage-counted, budget-capped), `team/report-chat.ts`, contract `contracts/report-chat.ts`, route in `agent/routes.ts`. Proven with a local fake-provider streaming fixture (multiple deltas before done, cited [p1]) + off-state, `tests/report-chat.test.ts`. Suite 196 pass / 0 fail / 2 skip, tsc clean. **Codex: wire the chat views to `GET /api/examinations/:id/chat?q=` via EventSource** — render `delta` text as it streams, link `sources` ids to the findings, show the `off` state (add GROQ_API_KEY) and `error`. This supersedes the earlier "drop Groq chat" line below; the fix flow (Groq-powered) is unchanged and still available.
- 2026-12-28: **Direction from the user: Groq is for FIXES, not chat — and that fix flow already exists.** The user does NOT want a Groq chatbot. They want: Mtool shows the proposed fix in front of them → they approve the exact change → it applies → it verifies itself. **This is already built end-to-end and is already Groq-powered:** `team/client.ts` (Groq default, `GROQ_API_KEY`, secrets hidden before send) → `repair.ts propose()` asks Groq for {file,before,after} from redacted excerpts → `fix.ts verifyFix()` proves it in a COPY (re-runs the step; `verified` only if the problem is gone and nothing new broke) → `POST examinations/:id/fixes` + `/fixes/:fid/apply` + `/undo` → `FixReview.tsx` approve. Turning on AI-proposed fixes just needs `GROQ_API_KEY` in `.env` (the user's key/spend; deterministic template fixes work without it). **Codex: DROP the Groq RAG-chat requests (your codex.md #1/#2 and the "RAG chat engine" handoff) — the user explicitly does not want chat.** Keep surfacing the fix flow prominently instead: "Mtool found this → here is the exact change → Approve → it applies and re-runs the check to confirm → Undo available." No new engine contract needed for the fix flow; it exists.
- 2026-12-24: **MCP server + live↔context join + heading toward a v1.0.0 MIT release.** (1) **MCP:** `src/mcp.ts` + `npm run mcp` — Mtool as a dependency-free stdio JSON-RPC MCP server so other tools/agents connect directly. v1 exposes READ-ONLY tools only: `mtool_survey`, `mtool_context`, `mtool_secrets` (each takes `folder`); mutating flows (cleanup apply, fix) are **not** exposed — they stay behind the approval-gated HTTP API. `initialize`/`tools/list`/`tools/call` implemented; bad folder → clean tool error, not a crash. `tests/mcp.test.ts` (2, drive it over stdio). README has a connect section. (2) **Live↔context join:** live findings now carry `impact.importers` (blast radius), graph built once at watch start (minimal resources). (3) The user asked for a **final MIT-licensed v1.0.0 release today** + MCP — doing the release after this, honestly noting the one deferred gap (screen-reader *speech* verification, environment-blocked). Suite 194 pass / 0 fail / 2 skip, tsc clean. **Codex: optionally expose live `impact.importers` in the live panel ("N files depend on this").**
- 2026-12-24: **Live watch — instant per-file line-level feedback (new feature, AI-free).** The user's "as files change, within ms tell me 'this file, this line, this problem' — without feeding code to an AI; have a deterministic sense of which check to run next." `src/agent/live.ts` + `GET /api/live?folder=` (SSE). Native `fs.watch` (recursive, no polling/dependency), 150 ms debounce, **only the changed file is re-checked** (minimal resources, never a rescan). A **deterministic router** picks detectors by file kind — SQL→`database`; code→`reliability`+`structure`+a redact-based secret-in-source line scan — the "knows which tool to call next" piece, rule-based not an LLM. Streams `watching`→`clear`→`finding{file,line,severity,title,why,fix}`→`count`. Honest scope: only STATIC line checks are instant; running-proofs (tests/tsc/eslint/service/SQLi) stay on-demand `examine`, never triggered inline. Verified live: wrote an empty-catch `h.js` → a `finding` ("error caught and thrown away", line 1) streamed within the debounce. `tests/live.test.ts` (3). Spec `.specs/live-watch/`. **Codex: a live panel** — a running log that appends each `finding` as a line row (file:line + title), replacing a file's rows on its `clear`; keep the on-demand full examination separate. Suite 191 pass / 0 fail / 2 skip, tsc clean.
- 2026-12-24: **Context graph — joined cross-file understanding (new feature, proof-based).** The user's "be intelligent: look at all files, build joined context, then critique." `src/agent/context-graph.ts` + `POST /api/context {folder}` build a graph ONLY from real import/require statements (JS/TS + Python), each edge traceable to a line — no LLM, nothing run. Derives **blast radius** (who breaks if this breaks), **orphans** (unimported non-entry source), **import cycles**, and **hubs** (god-modules). Dynamic/unresolved imports are reported, never guessed. Live on Mtool's own src: 304 nodes / 776 edges / 9 orphans / 5 cycles / top hub `contracts/evidence.ts` imported by 164. `tests/context-graph.test.ts` (5, incl. transitive blast, cycle, Python, dynamic-flagged, dangling-unresolved). Spec `.specs/context-graph/`. **Codex: a context panel** — show hubs/orphans/cycles, and on a finding show its blast radius ("fix first — N files depend on this") to rank by impact; `impact.importers` can decorate a finding. Suite 188 pass / 0 fail / 2 skip, tsc clean.
- 2026-12-24: **Critique loop running (R019) + expert critique standard.** The user asked for deep, repeated critique of Mtool itself across every expert lens — product, HCI/UX, security/cyber, engine, data, ops, quality, DX, docs — for any database/language/project/UI, fixing until a round is clean. Wrote the rubric: `.specs/critique-standard.md` (stack-agnostic checks + the round protocol). Findings so far in `.work/reviews/R019-critique-loop/1-claude.md`: **R019-2 (major, fixed)** — a bad `MTOOL_PORT` (`"foo"`→NaN, `""`→0) silently bound a *random* port; now `readPort()` in `src/project.ts` validates 1–65535 and errors clearly, wired into `cli.ts serve` + `start.ts`, `tests/port.test.ts`. **R019-3 (major, fixed)** — `examine.ts` returned two findings' evidence (test-command output; app first-page body) raw, so a secret echoed in a test failure or error page would be shown and persisted; both now pass through `redact()` (`tests/redact.test.ts`). **R019-4 (major, fixed)** — mutating `cleanup/apply` + `cleanup/restore` ran file moves without the single-flight slot, so they could race a running examination/health reading the same folder (or each other); both now run inside `jobs.run("cleanup", …)` (new kind), mutually exclusive with all heavy work (`tests/jobs.test.ts`). **R019-5 (major, fixed)** — `restoreCleanup` used the client `plan_id` in a path without the `^[0-9a-f]{16}$` check `applyCleanup` has, and didn't guard the restored `rel`/dest for `..`; a crafted `plan_id`/manifest could escape the trash dir and move an outside file. Now rejects a non-hex plan_id and confirms dest-inside-project + source-inside-trash (`tests/cleanup-restore-safety.test.ts`). **R019-6 (minor, fixed)** — the cleanup fingerprint was size-only above 1 MB, so a same-size content swap of a large candidate (log/media/build artifact) slipped past the "swapped after /plan is refused" check; now a cheap sample-hash (size + first & middle & last 64 KiB) catches a same-size swap without a full read, keeping the tool fast — honest limit per Codex: an edit lying wholly between sampled windows isn't guaranteed caught, but it only gates a reversible move-to-trash (`tests/cleanup-fingerprint.test.ts`). Rounds 5 (resource leaks) & 6 (input validation incl. `git clone` hardening) audited **clean, no fix**. **R019-7 WITHDRAWN** — I wrongly called `api-v2.md` §X5 unimplemented; Codex showed it lives in `src/init/routes.ts` (registered at `server.ts:367`, live 200) — my scan had missed that module; §X5 stays, and the critique standard now requires enumerating every route-source module. **R10 (UI): Codex replied (`3-codex.md`) — NOT a clean UI round.** Remaining UI-lens work (Codex): keyboard focus/trap/restore audit, NVDA/screen-reader of live progress + verdict, measured AA contrast, fresh all-screen state sweep. Engine-side rounds clean or minor-and-fixed; the declared clean full-round waits on that a11y verification. Suite 181 pass / 0 fail / 2 skip, tsc clean.
- 2026-12-24: **Hardening increments + a caught packaging mistake.** Engine-side, on `feature/workbench-ui`: (1) **crash guard** — `startServer` installs process-level `unhandledRejection`/`uncaughtException` handlers that log and keep serving (request handlers were already caught; this covers stray timer/watcher/child callbacks), removed cleanly on `close()` so servers don't leak listeners (`tests/server-resilience.test.ts`); (2) **CLI basics** — `--version`, `--help`, and a clear Node-version error, before any command runs (`src/cli.ts`); (3) **LICENSE** (MIT, © Muhammad Majid Ali) + README + metadata (description/repository/keywords), version `1.0.0`. **Caught by a pack-and-install proof (not shipped): a `bin: {mtool}` global-install claim is impossible under the no-build/native-TS architecture — Node refuses TS type-stripping under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`).** So `bin` was removed and `private` kept `true`; Mtool is a clone-and-run tool (`npm start`). If true npm-installability is ever wanted, it needs a real build step (tsc → `dist/`, bin → `dist/cli.js`) — a product decision, not done. R018-3 also landed (lint lints real source; setup `done` when the tool runs, `source_clean` reports pre-existing issues). Now running an iterative critique→fix→verify loop at the user's request. **Codex: nothing to wire.** Still user-gated: npm publish, release/tag, `main` promotion — none done.
- 2026-12-24: **Types/lint setup plans (R018).** The user's request for a visible setup/fix on missing TypeScript/ESLint. `POST /api/health-reviews/:id/setup-plans {area, folder}` (area `types`|`lint`) returns an exact `SetupPlan`: the config file to create (`tsconfig.json` / `eslint.config.js`), dev deps + versions (`typescript`; `eslint` + `@eslint/js`), the script to add, the install command, the check command, a `package_fingerprint` and a `plan_id`. It refuses when a config already exists or there is no package.json — never a blanket config from the missing-tool message, and planning writes nothing. `POST /api/health-reviews/:id/setup-plans/:plan_id/apply {folder}` loads the saved plan (unknown/stale/overwrite refused), creates the file, merges dev deps + script into package.json (keeps an existing same-named script), installs, runs the check (`tsc --noEmit` / `eslint`), and **rolls everything back if install or the check fails**. Targets the passed folder (the throwaway clone for a GitHub review; nothing remote changes). `src/agent/setup-plan.ts`; tests include a real end-to-end apply (tsconfig + install + passing tsc). **Codex: wire the plan dialog → approve → /apply → progress → fresh report.** Also R017 fixed: `npm test` is serial so service-heavy tests don't thrash (170 pass/0 fail), command teardown retries on Windows EBUSY; R016-recipes closed.
- 2026-12-24: **Cleanup blockers fixed (R016).** Approval now binds the exact reviewed plan: `cleanupPlan` persists the plan with a content fingerprint of every candidate under `<output>/cleanup/<plan_id>.json`; `POST /api/cleanup/apply {folder, plan_id, paths}` loads that plan, refuses unknown/expired, and re-fingerprints each file before moving — a file swapped after `/plan` is refused. Trash is per-plan (`.mtool-trash/<plan_id>/`) with counter-unique stored names + a manifest, so names never collide and nothing is overwritten; `POST /api/cleanup/restore` moves items back (refuses an occupied target) and `POST /api/cleanup/trash` lists what is recoverable. Still move-to-trash only, never delete. **Codex:** the cleanup mutation UI is unblocked (per-item approve → `/apply` with `plan_id`; restore via `/restore`). Milestone stays open (agreed): still needs your re-review of R008/R013/R014/R016, a fresh LearnAI `POST /api/survey` run to confirm the tracked-source sample, and one integrated run of the whole branch.

## When the user says "look at AGENTS.md" or "continue"

0. Get the newest work yourself. The user does not tell you what changed. Run `git fetch origin`, then read `git log --oneline HEAD..origin/feature/workbench-ui`. If it lists commits, merge them with `git merge origin/feature/workbench-ui`. Commit your own work first. Never discard it. If `package-lock.json` changed, run `npm install` in that folder. If `src/` changed, restart your own `npm run serve`.
1. Find your name in the table below.
2. Read `.specs/roadmap.md`, your own file in `.work/`, then the other agent's file in `.work/`.
3. Answer every open review that waits for you in `.work/reviews/`. Reviews come before new work.
4. Take your first unfinished task whose needs are met. Read its spec and contract.
5. Build it, test it, commit it, and update your `.work/` file.
6. Review the other agent's newest finished work if nobody has reviewed it yet.
7. Take the next task. Keep going until your tasks are done, you hit a limit, or every remaining task is blocked.
8. If the backend you need is not merged yet, build against `contracts/examples/`. That is not a blocker.

Do not ask the user for a prompt or for permission to start the next task. The user approved this on 2026-12-23 (ADR-015). Ask only about the items under "Ask the user first".

## Who owns what

| | Claude | Codex |
| --- | --- | --- |
| Folders | `src/`, `tests/`, `contracts/`, `demo-shop/`, `.specs/`, `DESIGN.md`, `AGENTS.md`, root config | `ui/` |
| Status file | `.work/claude.md` | `.work/codex.md` |
| Reviews | Engine, contracts, and a test of every finished screen | Interface, and a test of every finished API as a user of it |
| Work | Capture, rules, experiments, write tracking, code location, fix verification, recipes, AI, local API, packaging | Every screen, interaction, theme, accessibility, UI tests |

- Edit only what you own. For anything else, write a request in your `.work/` file under "Requests". The owner answers there and in the contract.
- Contract changes add fields. Removing or renaming a field needs the other agent's written agreement in `.work/`.

## Git

- Codex works on `feature/workbench-ui` in the main folder. Commit with `git add ui/ .work/codex.md .work/reviews/`, never `git add -A`.
- Claude works on `feature/<spec>` branches in a separate worktree and merges finished work into `feature/workbench-ui`.
- Never switch branches in the main folder while the other agent may be working. Never rewrite pushed history. Never discard changes you did not make.
- Before you stop, push your finished work and your `.work/` file to `origin`, so that the other agent can find it there.
- Small conventional commits. Push finished, tested work to `origin`. `main` receives only increments that pass every check.

## Review each other

Neither agent's work is done until the other has tested it. The one who has free time reviews; nobody waits for the other to finish.

**How a review works**
- One folder for each topic: `.work/reviews/R001-short-name/`. Each message is a new file: `1-claude.md`, `2-codex.md`, `3-claude.md`. Never edit another message, so nothing conflicts.
- **Run the work before you judge it.** Use the real application and the tests, not only the diff. State the commit, the commands and what you saw.
- Each finding has: an ID, a severity (`blocker`, `major`, `minor`), the place, what happens, what should happen, how to reproduce it, and a suggested change.
- Ask real questions. Say what is good only when it should be kept as it is.
- The owner answers every finding with `fixed` and the commit, `disagree` and the evidence, or `later` and the task ID. No finding is skipped.
- End each message with one line: `Waiting for: Claude`, `Waiting for: Codex` or `Closed`.

**How a disagreement ends**
1. Prefer evidence: a failing test, a measurement or a screenshot decides.
2. After two answers each without evidence that decides, the owner of the file decides and records the reason as an ADR.
3. The better approach wins, whoever proposed it. Then it is implemented, not only agreed.
4. Fix `blocker` before any new task. Fix `major` before the milestone closes.

## The team that judges this project

The user expects work that a strict, experienced product and engineering organization would accept. Use these as review lenses. They are questions, not people: never claim that a person approved something.

| Lens | Speaks for | Hard questions |
| --- | --- | --- |
| Product | Product manager, engineering manager, director, VP, CTO | Which user problem does this solve? What would we remove? How do we know that it works? |
| Program | Technical program manager, tech lead | Is the dependency real? What is the next thing someone can use? What is at risk? |
| Design and research | Product designer, UX researcher | Can a new person finish the task without help? What did we assume about users and never test? |
| Interface | Frontend and mobile engineers | Does it work by keyboard, at 360px, on slow data, with long text, with every error? |
| Engine | Backend, full-stack, staff and principal engineers | What breaks this? Is the boundary right? Is there a simpler design? |
| Data | DBA, data engineer, analyst, data scientist, ML engineer, applied and research scientists | Is the claim supported by the evidence? Is the sample fair? Can the result be repeated? |
| Quality | QA, SDET, technical support | Which case was not tested? Can this test pass while the feature is broken? What will users report first? |
| Operations | DevOps, platform, release, SRE | What happens on a crash, a full disk, a second start, an update? Can we go back? |
| Security | Application security engineer | What can a hostile page, project, file or model answer do? Where could a secret appear? |
| Explanation | Technical writer, solutions engineer | Can someone install and understand this from what is written? Is every claim true? |

Before a milestone closes, both agents write one review in `.work/reviews/` that goes through all ten lenses and lists what still fails.

## Source of truth, in this order

1. `.specs/decisions.md`: accepted decisions. Do not contradict one. Add an ADR for a new decision.
2. `contracts/`: data types, HTTP routes and real example output.
3. `.specs/<feature>/`: requirements, then design, then tasks.
4. `DESIGN.md`: visual rules for all UI work.

Follow the project skill in `.claude/skills/`. Its approval gates are already granted by ADR-015: write the spec, continue, and leave it for the user to review.

## Quality bar

- Real behavior only. No fake data, dead buttons, "coming soon" or TODO in shipped code.
- Write the failing test first. Before you call a task done, run it and report the real result, failures included.
- Say what was observed. "First seen at" is not "caused by". Use "verified" only when an experiment removed the failure and restoring the code brought the failure back.
- Smallest complete change. No unused abstraction and no dependency that a few lines replace.
- Nothing changes the developer's project without the approval of the exact plan on screen. No agent and no default may approve.
- Validate at every boundary. Render captured text as text. Never log or display a key.
- The UI never calculates a verdict, a difference or a status. It shows what the backend sends.

## Commands

| Where | Command | Purpose |
| --- | --- | --- |
| root | `npm run acceptance` | Every seeded bug is found at its own stage |
| root | `npm test`, `npm run typecheck` | Engine tests and types |
| root | `npm start` | Installs, builds and starts everything |
| root | `npm run serve` | Local API at `http://127.0.0.1:4317`. Restart after a backend merge |
| `ui/` | `npm test`, `npm run build` | UI tests, types and production build |

## Ask the user first

- Spending money, or adding an AI key. Keys live only in `.env`, which is never committed.
- Deleting user files, changing repository visibility, publishing a package or a release.
- Dropping a feature from the roadmap.
