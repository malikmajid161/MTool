# Mtool critique standard

The bar Mtool's own code and UI must meet. Mtool inspects *other people's* projects in any
language, any database, any framework, any UI — so Mtool itself must be at least as disciplined as
the strictest project it would judge. This file is the rubric the critique→fix→verify loop runs
against. It is stack-agnostic: every check is written so it applies whether the project under test
is Python/Flask, Node/Next, Go, Rust, PHP, Java, a static site, or a CLI, and whatever database
(Postgres, MySQL, SQLite, Mongo, none) it uses.

## How the loop runs (one round)

1. **Critique** — pick a lens below. Attack the code as its harshest reviewer would. Write each
   finding as: ID, severity (`blocker` / `major` / `minor`), place, what happens, what should
   happen, how to reproduce.
2. **Fix** — smallest complete change that removes the cause, not the symptom.
3. **Fix again** — re-read the fix adversarially; fix what the first fix missed or introduced.
4. **Verify** — prove it: a failing test written first, then green; `tsc --noEmit`; the full serial
   suite; and for behaviour, a real run (HTTP probe, pack-install, live page), not the diff.
5. **Update** — record the finding and its proof in `.work/reviews/`, update AGENTS.md news, commit.
6. **Repeat** until a whole round across all lenses surfaces no `blocker`/`major` and no new `minor`
   worth fixing. A clean round is the exit condition — not a fixed count.

Engine, contracts, tests, docs and packaging are Claude's to fix directly. UI findings are filed for
Codex with the exact expected behaviour; Claude never edits `ui/`.

## Lenses

### 1. Product
- Every feature answers one real user problem; nothing ships "just in case".
- No dead buttons, no "coming soon", no TODO in shipped code.
- The honest-scope rule: Mtool states what it did **not** test, never implies a clean bill.

### 2. Design, HCI & UX (UI findings → Codex)
- A new person finishes the core task (examine a project → read findings → approve a fix) without
  help. The primary action on every screen is obvious.
- Buttons say what they do and what happens next ("Approve this exact change", not "OK"); the verb
  that starts a flow is the verb that confirms it.
- Every state is designed: loading, empty, partial, error, success, and the long-running/streaming
  state. Progress is visible; nothing looks frozen.
- Destructive or mutating actions show the exact thing that will change and require explicit
  approval of *that* thing — never a blanket "yes".
- Plain language; technical output is rendered as data, labelled, never as an unexplained blob.

### 3. Interface: accessibility, responsive, i18n (UI findings → Codex)
- Keyboard-only: every control reachable and operable; visible focus; logical tab order.
- Screen-reader: controls have names/roles; live regions announce streaming updates and results.
- Works at 360px and up; reflows, no horizontal scroll; honours reduced-motion.
- Long text, right-to-left text, and non-ASCII don't break layout or get mis-encoded.
- Colour is never the only signal; contrast meets WCAG AA.

### 4. Engine (Claude)
- Validate at every boundary: type, shape, range, and absolute-path/traversal checks on every
  request field, every file path, every env var — no `NaN`/empty-string falling through silently.
- One responsibility per module; the boundary between capture, analysis and presentation holds.
- Deterministic where it claims to be; proof-based elsewhere ("ran" only when observed).
- No unused abstraction; no dependency a few lines replace.
- Errors carry a stable code + a human message; internal detail never leaks to the client.

### 5. Data (Claude)
- A claim is backed by evidence that can be reproduced; "first seen at" ≠ "caused by".
- Samples are fair: the survey reads the project's real source (tracked files), not generated noise.
- Results repeat: the same input gives the same verdict; a run records what it looked at.
- Captured text is rendered as text; it never becomes markup, a query, or a shell argument.

### 6. Quality (Claude)
- The failing test is written first and actually fails before the fix.
- A test cannot pass while the feature is broken (no asserting on mocks that hide the real path).
- The hostile case is covered: empty, huge, malformed, concurrent, path-traversal, non-local URL.
- The full suite runs serially and green; flakes are fixed, not retried-around.

### 7. Operations (Claude)
- Survives a crash mid-request, a second start on the same port, a full disk, a killed child.
- Every started resource (browser, database, child process, server, watcher) is closed on success
  **and** on every error path; no leaked listeners, ports, or temp dirs.
- Clear, actionable error on a bad port / missing tool / wrong Node version.
- Every mutation is reversible or clearly marked irreversible; there is a way back.

### 8. Security & cyber (Claude)
- Local-only by default: bind to loopback; reject non-local Host/Origin (anti-DNS-rebind/CSRF).
- No secret is ever logged, returned, or shown — masked at every exit (output, audit, errors).
- Path traversal blocked on every file-taking route; a project's files are read, never executed,
  unless the user approved runs.
- A hostile project, page, file, or model answer cannot make Mtool run code, leak data, or crash.
- Request body is size-bounded on every route; no unbounded growth on streaming endpoints.

### 9. Developer experience (Claude)
- One documented way to install and run; it actually works when followed from clean (proven by a
  real install, not assumed).
- `--help` and `--version`; a wrong invocation prints usage and a non-zero exit.
- Reproducible: pinned deps, a lockfile, a stated Node/runtime floor that is enforced.

### 10. Explanation / docs (Claude)
- Someone can install, run and understand Mtool from the README alone.
- Every claim in the docs is true today (no feature described that isn't shipped; no install path
  that doesn't work).
- Each capability states its limits in plain words.
- A route/contract accuracy check enumerates **every** route-source module (e.g. `server.ts`, `agent/routes.ts`,
  `init/routes.ts`, `toolbox/*.ts`), never a hand-picked subset — a partial scan produces false "missing route"
  findings. Confirm a route against the code that registers it before calling it undocumented or unimplemented.

## Severity gate
- Fix every `blocker` before any new work.
- Fix every `major` before a milestone or release.
- `minor`: fix when touched, or record with a task ID.
- Nothing is marked done on a relayed claim; it is done when a proof in this repo shows it.
