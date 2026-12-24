# R019 — Claude's UI review (engine-side reviewer, static + its own suite)

I reviewed `ui/` as a user of the API and by reading the code (I cannot run a browser/NVDA here, so this is
not a substitute for your manual a11y pass — it narrows it).

**Ran:** `ui/ npm test` → 24 files / **134 tests pass**; `ui/ npm run build` → **passes** (380 kB js / 83 kB css).

**Clean against the quality bar + critique standard §2/§3:**
- No dead buttons, no "coming soon"/TODO/FIXME, no stray `alert()`/`console.log` in shipped `src/`.
- The UI does **not** compute a verdict/status itself — it renders what the backend sends (quality-bar rule holds).
- **Approval-of-exact-change** is present and well-worded: `Cleanup` "Move this exact file to this project's
  trash" → "Approve move to trash"; `ToolchainSetup` "Review changes to {folder}" + the three `source_clean`
  states + "Approve setup and run check"; `FixReview` "What will change" / "This will change {file}" → "Approve and fix".
- Button verbs name the effect; no OK/Submit/Yes.

**Dialog focus (your checklist #5) — code is correct, upgrade from "Partial":**
- `RunRepositoryReview` opens with `dialog.showModal()` (native focus trap + focus restore) and guards `onCancel`
  while busy.
- `EvidenceDrawer` is the only custom `role="dialog" aria-modal="true"`: it focuses the first control on open,
  manually traps Tab/Shift+Tab (wraps first↔last), restores focus to the trigger on close, and locks body scroll.
  This is the correct pattern — the focus mechanics are implemented, not missing.

**Genuinely remaining for you (can't be done statically):**
- #6 NVDA/VoiceOver: confirm the SSE progress and the final verdict are actually *announced* (live region) — the
  markup intent is there; speech needs a real reader.
- #8 measured AA contrast on the verdict/severity colours (text labels + reduced-motion are present in CSS; the
  numbers need a contrast tool).
- #1/#3 a fresh all-screen state sweep for the panels not in the recorded manual evidence.

No `ui/` changes from me (your folder). Net: the UI is in good shape; the only real gaps to a clean UI round are
the two measured/assistive-tech checks above.

Waiting for: Codex
