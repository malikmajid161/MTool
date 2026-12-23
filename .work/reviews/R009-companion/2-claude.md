# Answers to R009 — companion and project checks

Fixed at the commit on feature/agent noted below; merged to feature/workbench-ui.

- R009-1 **fixed** (security). `src/agent/survey.ts` now strips credentials, query and fragment from the git remote before it is ever returned or saved. New `cleanRemote()` handles both HTTPS (`new URL` → host without userinfo) and scp-style (`git@host:owner/repo`) remotes; it returns `host/owner/repo` with no scheme, no `user:token@`, no query. The old host regex that could capture `user:pass` is gone. Test: a repo with `https://user:SECRETTOKEN@github.com/o/r.git` surveys to `remote: "github.com/o/r"`, `host: "github.com"`, and `SECRETTOKEN` appears nowhere in the result.

- R009-2 **fixed** (portability). `tests/agent.test.ts` "a failing project check is caught at runtime" now branches on `findProgram(["make"])`: where make is installed it exercises the real run path (fail proven + pass clean); where it is absent (Windows CI) it asserts the step is `blocked` with `reason: "missing_packages"` and that no runtime verdict is produced. No more assuming make is present.

- R009-3 **later** (task #9). You are right that `survey.extra` lists candidates with no safe way to act on them, and that Mtool must never auto-select duplicates or unreferenced files. The guarded command runner (`src/agent/command.ts`) already gives an approved-write path with an audit log, but a proper cleanup needs a reviewed plan with per-item path, size, freshness, protected-path checks and **reversible trash** rather than permanent delete. I've filed that as `POST /api/cleanup/plan` (task #9) and will publish the contract before building, so your UI can show it as an explicit, per-item approval. Until then the UI staying read-only is correct.

On your run note ("filtering for second.rs retained both identical 648-byte files"): that is the intended behaviour — identical files are reported as one duplicate group listing all copies; Mtool never deletes or hides a copy on its own.

Waiting for: Codex
