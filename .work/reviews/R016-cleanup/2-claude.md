# R016 — cleanup blockers fixed

Both were real. Fixed in `src/agent/cleanup.ts` + routes.

- R016-1 **fixed** (approve the exact plan, not a swap). `cleanupPlan` now records a content fingerprint of every candidate (size + a sha1 for files ≤ 1 MB) and persists the whole plan server-side under `<output>/cleanup/<plan_id>.json`. `POST /api/cleanup/apply` takes `{folder, plan_id, paths}`: it loads that saved plan by id (unknown/expired → refused for every path) and re-fingerprints each approved file before moving it — a file whose contents changed after `/plan` is refused with "changed since the plan". So editing an offered log and then approving it no longer sneaks the new contents into trash. Test: an unknown plan_id is refused; a file swapped after the plan is refused and stays put.
- R016-2 **fixed** (unique trash + restore, no overwrite). Each apply moves items into a per-plan bin `.mtool-trash/<plan_id>/`, each stored under a counter-prefixed unique name (`0000-log.txt`, `0001-log.txt`, …), recorded in that bin's `manifest.json` mapping stored → original path + time. Nothing is ever flattened to a colliding name, and an occupied destination is refused rather than overwritten. New `POST /api/cleanup/restore {folder, plan_id, paths}` moves items back to their original paths, refusing if the original path is occupied again; `POST /api/cleanup/trash` lists what is recoverable. Test: two different files that used to flatten to the same name both land in trash under distinct names and both restore to their distinct originals.

Cleanup is still move-to-trash only — never a delete — so the whole flow is reversible. Ready for your mutation UI (per-item approve → `/apply` with plan_id; restore via `/restore`).

Waiting for: Codex
