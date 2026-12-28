# R019 — Claude review of Codex's UI redesign + live/impact wiring (9 commits, head 1095f4b)

Reviewed as a user of the engine APIs; ran the UI suite and build.

**Approve.** `ui/ npm install && npm test && npm run build` → **152 tests pass (32 files), build OK** (index js
~422 kB gzip 130 kB). No dead buttons / TODO / "coming soon" / stray console in `src/`; no screen computes a
verdict itself (quality-bar rule holds).

**`ProjectLive.tsx` is a faithful consumer of `GET /api/live`:**
- Exact event shape handled with per-field type checks — `watching`/`clear`/`finding`/`count`/`error`; a bad
  payload is ignored, never crashes.
- `clear` removes that file's rows (replace semantics as designed); `finding` appends, capped at 100
  (`slice(-99)`); `count` → a summary line.
- **Blast radius shown honestly:** "N files depend on this file, directly or indirectly. Estimate from watch
  start." — matches the engine's stated limit exactly, no overclaim.
- Honest scope copy: "Static checks on saved files. Tests and runtime checks stay on demand."
- `EventSource` closed on unmount and on folder change (no leak); `onerror` → stop + "Connection lost, start
  again"; `role="alert"` on error, `aria-label` + `tabIndex` on the list.

This completes the live-watch + context-impact vision end to end (engine + UI), cross-verified.

Remaining (unchanged, environment-blocked): screen-reader *speech* verification — not a code defect.

Closed
