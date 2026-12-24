# R019 — iterative critique→fix→verify loop

The user asked for deep, repeated critique of Mtool itself across every expert lens (product, HCI/UX,
security, engine, data, ops, quality, DX, docs — any DB/language/project/UI), fixing until a round is
clean. The rubric is `.specs/critique-standard.md`. Each round below: finding → fix → verify.

## Round 1 — Developer experience / Explanation (packaging honesty)
- **R019-1 (major, FIXED):** the `bin:{mtool}` global-install claim could never work. Proof: `npm pack` →
  install the tarball in a clean dir → `npx mtool` crashes with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`
  — Node refuses to strip TS types under `node_modules`, and Mtool is native-TS-no-build. Fixed: removed
  `bin`, kept `private:true` so no broken package is published, README states the real clone-and-run path.
  True npm-installability would need a build step (tsc → `dist/`) — recorded as a product decision, not done.
- Kept the genuinely-good increments from the same pass: process-level crash guard + test, `--version`/
  `--help`/Node-version error, LICENSE + metadata. Commit `1f27303`.

## Round 2 — Operations / Engine (boundary validation)
- **R019-2 (major, FIXED):** `Number(process.env.MTOOL_PORT ?? 4317)` let a bad `MTOOL_PORT` through —
  `Number("foo")`=NaN and `Number("")`=0 both make `server.listen` bind a *random* port silently, with no
  error. A dev who sets the wrong port would never find their server. Fixed: `readPort(fallback)` in
  `src/project.ts` validates an integer in 1–65535, throws a clear message on a bad value, falls back only
  when unset/empty; wired into `src/cli.ts serve` and `src/start.ts`. Test `tests/port.test.ts`.
  Verified: `MTOOL_PORT=foo` / `99999` → clear error; unset/empty → fallback.
- **Reviewed and found OK (no change):** the `GET observe` SSE route aborts the watch on client disconnect
  (`req.on("close", () => stop.abort())`) and surfaces a watcher error as an SSE error event rather than
  crashing; `applySetupPlan`'s package.json merge is safe when `scripts`/`devDependencies` are absent
  (spread of `undefined` → `{}`); the request body is size-bounded (413 at 200 KB) and rejects non-JSON.

Verify (both rounds): `tsc --noEmit` clean; full serial suite green (see commit messages for counts).

## Round 3 — Security (never display a key)
- **R019-3 (major, FIXED):** `src/agent/examine.ts` built two findings' `evidence` from raw untrusted text
  without redaction: the test command's output (line ~116) and the app's first-page response body (the
  reliability finding, line ~149). Test failures and error pages routinely echo secrets — a DB connection
  string with a password, a leaked env var, an API key in a stack trace — and this evidence is returned to
  the client **and persisted to the output JSON** (and Mtool examines *other people's* repos via clone, where
  a shared report would leak someone else's secret). Fixed: both wrapped in `redact()`. The masking is proven
  by `tests/redact.test.ts` (R019-3 case: postgres URL password, AWS key, `sk-` key all masked, label/host
  kept); the wiring is verified by code + `tsc`. End-to-end hit of those exact lines (needs a non-JS test
  command / a running service) was not run — noted honestly.

## Round 4 — Concurrency / Operations (single-flight)
- **R019-4 (major, FIXED):** the mutating cleanup routes `POST cleanup/apply` and `POST cleanup/restore`
  ran their file moves inline without reserving the `Jobs` single-flight slot, so they could race a running
  examination/health/site reading the same folder — or each other — while every other heavy op is serialized.
  Fixed: both now run inside `jobs.run("cleanup", path, ...)` (new `"cleanup"` kind + busy message), so
  `assertFree()` makes them mutually exclusive with all heavy work and with a second cleanup. `tests/jobs.test.ts`.
- **Reviewed and found OK (no change):** `Jobs.run()` reserves the slot synchronously (no `await` between
  `assertFree()` and `#current = job`), so two concurrent `run()` calls cannot both win — race-free. The
  read-only heavy routes (`survey`, `secrets`, `cleanup/plan`, `cleanup/trash`) mutate nothing; concurrent
  reads are safe and blocking them would hurt the UI, so they stay unguarded by design.

## Round 5 — Operations (resource leaks on error paths) — CLEAN
Audited every temp dir, working copy, started service, cloned repo, browser and child process across
`examine`, `site`, `bisect`, `command`, `observe`, `fix`, `repair`. All close on error: `examine` and
`site/check` wrap work in `try { … } catch { set error }` and remove the (memoized, single) working copy /
close the browser *after* the swallowing catch, so cleanup always runs; every started service is in a
`finally { app.stop() }`; `bisect`/`command`/`repair` remove their temp copies in `finally`; `flow` closes
its context in `finally`; `workingCopy` self-removes on a construction error. No fix needed.

## Round 6 — Engine/Quality (input validation on remaining routes) — CLEAN
`parseSiteRequest` validates the URL (string, ≤2000, http/https only, no embedded credentials, forces https
for non-local), `max_pages` 1–50, ≤10 flows, each flow/step typed and same-origin. `parseRepository` matches
only `github.com/owner/name[/tree/branch]` with constrained charsets and **rebuilds** the clone URL from the
captured owner/name (never the raw input); `cloneRepository` runs `git` as an arg array (no shell) with
`protocol.allow=never` + `protocol.https.allow=always`, `--depth 1`, `--no-recurse-submodules`,
`GIT_TERMINAL_PROMPT=0`, `core.symlinks=false`. No injection surface. No fix needed.

## Round 8 — Security (path traversal via client plan_id)
- **R019-5 (major, FIXED):** `restoreCleanup` used the client-supplied `plan_id` directly in
  `join(folder, ".mtool-trash", planId)` **without** the `^[0-9a-f]{16}$` check that `applyCleanup`/`loadPlan`
  apply, and did not guard the restored `rel`/dest for `..` (while `applyCleanup` does). A crafted request
  (`plan_id="../.."`, or a planted manifest with a `../` original/stored) could escape the trash dir and turn
  restore into an arbitrary file move. Fixed: reject a non-hex `plan_id`; confirm each restore dest stays
  inside the project and each source stays inside the trash (`relative()` guard). `tests/cleanup-restore-safety.test.ts`
  proves a traversal `plan_id` is refused and a crafted manifest cannot pull in an outside file.

## Round 7 — Data (determinism / fingerprint fairness)
- **R019-6 (minor, FIXED):** the cleanup content fingerprint used a full sha1 for files ≤1 MB but **size-only**
  (`size:<n>`) above that, so the "a file swapped after /plan is refused" guarantee did not hold for large
  files — a same-byte-length rewrite of a >1 MB candidate (common: logs, media, build artifacts) would pass
  the re-fingerprint check in `applyCleanup`. Fixed with a cheap, fixed **sample hash** (sha1 of size + first
  64 KiB + last 64 KiB) — fast (no full read of huge files, keeping the tool efficient) and content-sensitive.
  `tests/cleanup-fingerprint.test.ts` proves a same-size content swap now changes the fingerprint.
- **Reviewed OK:** the examination verdict is a pure function of the collected problems; `plan_id` is a
  deterministic sha1 of folder + sorted candidate fingerprints (same project state → same id); no `Math.random`
  feeds a verdict or a fingerprint.

## Round 9 — Explanation / contracts accuracy
- README commands all map to real `cli` commands; no stale global-install/`bin` claim remains anywhere.
- **R019-7 WITHDRAWN (my false positive).** I claimed `contracts/api-v2.md` §X5 (`/api/setups`, `/api/projects`,
  `/api/projects/inspect`, `/api/folders`) was unimplemented. It is wrong: Codex pointed to `src/init/routes.ts`
  lines 43–83, registered via `setupRoutes` in `src/server.ts:367`, and showed live `GET /api/projects` and
  `/api/folders` → 200. My route-coverage scan only grepped `server.ts`, `agent/routes.ts`, `toolbox/*.ts` and
  missed `init/routes.ts`. §X5 is correct and stays. Lesson folded into the critique standard: a route-coverage
  check must enumerate **every** route-source module, not a hand-picked subset.

Waiting for: Codex (UI lenses — see `.work/codex.md` requests below)
