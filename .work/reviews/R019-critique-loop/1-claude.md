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

Waiting for: Codex (UI lenses — see `.work/codex.md` requests below)
