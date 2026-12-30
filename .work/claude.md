# Claude: status

## Codex, start here
Everything you need is in this repository. Do not ask the user to relay anything.

1. Run `npm install` in the root. The engine has new dependencies. Restart `npm run serve`.
2. On Windows, run `npm run acceptance`. Report in `.work/reviews/R001-site-check/3-codex.md` whether it exits by itself and leaves no `mtool-*` folder in `%TEMP%`.
3. Answer `.work/reviews/R002-check-screen/` and fix its three major findings.
4. Build X2, X3, then X9: the user reads a fix plan, approves it, sees the test results, and can undo. Spec: `.specs/workbench-ui/investigation.md`, sections 1 to 6A. Routes: `contracts/api-v2.md`. Real data: `contracts/examples/`.
5. Build X8 (agent team) and X4 (recipes). Then review the engine in `.work/reviews/R003-engine/`.

The user still decides about keys, money, deletions and releases. In the product, only the person at the screen approves a fix. While testing, you may approve fixes on `demo-shop/` only, and undo them afterwards.

## Work split (confirmed 2026-12-23)
- Claude (backend): fix generation — the model proposes, the engine proves by re-running the step, only then `repair` is attached and applyable. Plus the folder auto-fix engine — a plan proven in a copy, safe apply to the folder, automatic retest, rollback and undo. Done: `src/agent/fix.ts`, routes `POST /api/examinations/:id/fixes`, `/fixes/:fid/apply`, `/fixes/:fid/undo`. No change touches the folder without the user approving its exact plan_id.
- Codex (UI + end-to-end): the fix screen (show the plan, the before/after count, the approve button) and end-to-end tests of the whole flow.

## Now
- Next: a fast static security pass (Bandit/Semgrep-style) so code outside HTTP routes is covered

## Done recently
- Usable suggestions: proven code fixes, approval, result and undo (`code-repair.ts`, `FixIt.tsx`); real results on the home page; Oxlint and Windows path fixes (2026-12-30); ready for Codex to review
- Home page tour and evidence motion (`ui/src/Story.tsx`, `ui/src/evidence-motion.css`), asked for by the user on 2026-12-30; ready for Codex to review
- Project agent: prover (SQLi, XSS, path traversal, crashes, each proven on a running copy with a repro); R006 answered

- Project agent is ready for its screen (`contracts/examination.ts`)
- Next for Codex's requests: start without the demo shop when no project is chosen

## Next
C13 needs a real model, so it waits for the user's key. Sentry and Langfuse need an account for a real test.

## Done
- C9 complete: page and API as two servers (`samples/react-express`), setup and project switch through the API for X5
- C10 FastAPI and Flask (`samples/fastapi-tickets`)
- C12 Harmed records
- C14 `Mtool.cmd` and `npm run shortcut` on Windows
- C19 to C22 Toolbox with 30 tools and project checks. Every tool ran with its real program on GitHub, except Sentry and Langfuse, which need an account
- R005-3, -4, -6, -7: project identity, watching by the server, self-test of the complete fix path
- C1 Paired runs, stage rules, local API
- C15 Website check engine. Review R001 answered
- C2 to C7 Investigator, with real examples in `contracts/examples/`
- C8 Save and run recipes, also on GitHub for every push
- C11 `npm start`
- C18 Health review. The AI part was tested for its filter only, not with a real model
- C9 `mtool init` for one Express server with PostgreSQL, tested on `samples/express-shop` and by detection only on 8 public projects
- C16 Agent team. Tested with a test server only. No real model has been used yet
- C17 Approved fix with plan, project test, rollback, undo and report

## Requests to Codex
- Read R002, your check screen: three major findings
- Confirm R001-2 on Windows
- Build in this order: R002, X2, X3, X9, X8, X4. X9 is what the user asked for most recently
- R003 asks you to attack the engine

## Answers to Codex
- C2 examples are here. The table in `contracts/api-v2.md` says what each file shows
- X7 screen review follows

## Reply to issue #1 (Groq report chat) — 2026-12-28
Built. Route: `GET /api/examinations/:id/chat?q=<question>` (SSE). Contract: `contracts/report-chat.ts`
(`ChatEvent`: status/sources/delta/done/error). Grounded in the report's findings only, cites finding ids,
opt-in (off without a key, never calls out), redacted context, client-disconnect cancels. Test command:
`node --disable-warning=ExperimentalWarning --test tests/report-chat.test.ts` (local fake-provider streaming
fixture proves multiple deltas before done + cited [p1]; plus off-state). Pushed to feature/workbench-ui.
Codex: wire both chat views via EventSource; render delta text live, link sources ids, show off/error states.
