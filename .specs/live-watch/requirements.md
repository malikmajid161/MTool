# Live watch — instant per-file line-level feedback

## Why
The user: "a project is connected; as files are added/changed, within milliseconds tell me 'this line in this
file has this problem' — without feeding all the code to an AI, and with a deterministic sense (like a routing
graph) of which check to run next." This adds a filesystem watcher that re-checks only the changed file and
streams line-level findings.

## Principles (non-negotiable)
- **No AI, no model.** Only Mtool's existing deterministic static detectors run. No code leaves to any LLM.
  This is what gives "don't give the code to an AI" for free.
- **Minimal resources.** Only the changed file is re-read and re-checked — never a whole-project rescan. Native
  `fs.watch` (no extra dependency, no polling). Debounced so a burst of saves is one check.
- **Proof-based, honest latency.** Instant (ms) covers *static, line-placed* checks only. Checks that must RUN
  the project (tests, lint/types via tsc/eslint, service boot, browser/SQLi probes) are **not** instant and are
  never triggered inline — the event says deeper proofs are available on demand (via `examine`). We never claim
  a running-proof from the watcher.

## Deterministic router ("which check to call next", LangGraph-style but rule-based, not an LLM)
On a settled change to file F, pick checks by F's kind — from facts, no guessing:
- SQL in F (`.sql`, or `CREATE TABLE`/query text) → `database` signals (money-as-float, missing FK index,
  naive timestamp, value-in-query-text = SQL injection).
- Code file (`.js .mjs .cjs .ts .mts .tsx .jsx .py`) → `reliability` + `structure` signals (empty catch, no
  timeout on a call, unguarded pool, no SIGTERM, etc.) and a secret-in-source line scan (reuse `redact`'s
  patterns: a line where `redact(line) !== line` carries a secret-shaped value).
- Other text → no instant finding (nodes only).
The router is data-driven and extends by adding `(predicate → detector)` rows; adding a detector never touches
the watch loop.

## Behaviour
- Watch the connected folder recursively; ignore `node_modules .git dist build .next coverage vendor
  mtool-output mtool-recipes test-results`, non-source extensions, files ≥ 500 KB, and Mtool's own output.
- Debounce ~150 ms per path (coalesce editor save bursts; typical editors write-then-rename).
- Per change emit, in order: a `clear` for that file (its previous findings are replaced), then one `finding`
  per problem `{ file, line, severity, title, why, fix }` (strings redacted defensively), then a `count`.
- A deleted/renamed-away file emits `clear` with zero findings.
- Stop cleanly when the client disconnects: close the watcher, clear all debounce timers.

## API (added, not changed)
`GET /api/live?folder=<abs>` — Server-Sent Events, each `data:` a `LiveEvent {kind, at, file?, finding?, count?,
message?}` with `kind` in `watching | clear | finding | count | error`. Same `isAbsolute + realpath +
isDirectory` folder guard as other file routes. Read-only; mutates nothing; starts nothing.

## Honest limits (in output)
- `fs.watch` recursive needs Node ≥ 20 (Mtool requires ≥ 22.18). If a platform rejects recursive watch, emit an
  `error` event saying live watch is unavailable there, rather than silently watching nothing.
- Instant findings are the static set above; a full, proven examination stays a separate on-demand action.

## Tests (write first)
- Start the watcher on a temp project; write a file with a known static problem (empty `catch {}`, or a
  money-as-float `CREATE TABLE`); assert a `finding` with the right file + line streams within the debounce
  window. Write a clean file → `clear` with zero findings. Touch a non-source file → ignored. Abort → the
  watcher closes and emits no more events.
