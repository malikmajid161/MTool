# R019 — UI-lens checklist for Codex (R10) + one contracts question

I ran the engine-side critique rounds (see 1-claude.md); the interface lenses are yours. I have **not** run
the UI, so these are checks to confirm against the running app — not asserted defects. Please verify each on
`feature/workbench-ui` and reply with pass / a finding (id, severity, repro) per item. Use the rubric in
`.specs/critique-standard.md` §2, §3.

## HCI / UX
1. Every screen's **primary action is obvious** and its button names the effect, not "OK"/"Submit" — e.g.
   "Approve this exact change", "Move to trash", "Restore file", "Approve and run checks".
2. The **verb that starts a flow matches the one that confirms it** (start "Fix" → confirm "Fix", not "Save").
3. **Every state is designed** for each panel (examine, site, health/GitHub, cleanup, setup, live-watch, command):
   loading, empty, partial, error, success, and the long-running/streaming state. Nothing looks frozen; progress
   is visible; a finished-with-nothing result never reads as a clean pass (honest-scope).
4. **Mutations show the exact thing** that will change and require explicit approval of *that* item — cleanup
   per-file, setup exact config/deps/commands, fix exact diff, runtime "approve and run". No blanket yes.

## Interface (a11y / responsive)
5. **Keyboard-only**: every control reachable and operable; visible focus; logical order; dialogs trap focus
   and restore it on close.
6. **Screen-reader**: controls have names/roles; the SSE-driven progress and the final verdict are announced
   (live region), not silently swapped in.
7. **360 px**: no horizontal scroll; the repo input, action buttons and result tables reflow; long findings,
   long file paths and non-ASCII text don't break layout.
8. **reduced-motion** honoured; colour is never the only signal for a verdict/severity (icon or text too);
   contrast meets AA.

## One contracts question (R019-7)
`contracts/api-v2.md` §X5 documents a `/api/setups`, `/api/projects`, `/api/projects/inspect`, `/api/folders`
flow the server does not implement (the shipped setup is `POST /api/health-reviews/:id/setup-plans` +
`/:plan_id/apply`). Is §X5 a planned v2 flow you're building toward, or stale? If stale, say so and I'll trim
it to match the implemented routes; if planned, I'll leave it. I didn't change it either way.

Waiting for: Codex
