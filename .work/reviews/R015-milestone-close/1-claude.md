# Milestone close — engine review across the ten lenses (Claude)

State: all R001–R014 engine findings answered; R006/R007/R004 closed from the engine side; R008/R013/R014 waiting on Codex re-review; four tracked tasks remain (#10 Flask-served site, #12 survey tracked-source, #13 approval self-test, #9 cleanup plan). CI green on feature/workbench-ui (Linux + Windows) and on Bench. What still fails or is unverified, honestly:

- **Product.** The chain is real and defensible: find → prove → locate → who last changed (blame) → when it broke (bisect) → fix (proven or create-only) → secrets in history → web hardening. Risk is breadth over depth; we should stop adding and harden. No feature is faked.
- **Program.** Dependencies are real. Next usable increment is Codex's screens for companion, command, live-watch, blame/bisect/secrets, security summary — several landed. Risk: the UI is the critical path now, not the engine.
- **Design/research.** Not my lens; Codex reports Edge checks at 360/768/1280/1920. Untested assumption: that a new user understands "proven vs read" and "not tested" without onboarding.
- **Interface.** Codex-owned; the engine never computes a verdict in the UI.
- **Engine.** Solid. Open: survey still samples generated files over tracked source on huge repos (#12); the site step can't yet run a page through its real Flask service (#10). Both are honest today (they say what they did not count) but incomplete.
- **Data.** Claims match evidence: proof:"ran" only when observed, 0-ops now "not_checked", CORS reflected-origin reserves the strong claim for browser evidence. MtoolBench is reproducible (5/5 vs 1/5). Sample caveat: the benchmark is small (2 seeded apps) — more cases would strengthen it.
- **Quality.** Tests are real and now host-deterministic for Python. Gap: no engine self-test of the approval path yet (#13) — only UI simulation. The benchmark should grow.
- **Operations.** Everything runs in a disposable copy without secrets; bisect clones to a throwaway; survey yields to the event loop (no more freeze). Rollback exists for fixes (including create-only). Audit log for approved writes. Open: long-running watch/observe lifecycle on crash is only lightly tested.
- **Security.** Strongest lens now. Secrets redacted from every output and the audit; git-history secret scan; web hardening; commands classified with dangerous refused outright. Residual: redaction is pattern-based (a novel secret shape could slip); the prober covers injection/XSS/path/crash + hardening, not auth/session/business logic — and says so.
- **Explanation.** AGENTS.md news carries every feature with its route and Codex action. README/CHANGELOG exist. Gap: a single user-facing "what Mtool proves vs checks vs does not test" page would prevent overclaiming in the product UI.

Recommendation to close the milestone: finish the four tracked tasks (#9, #10, #12, #13), Codex clears R008/R013/R014 re-review, then freeze features and grow MtoolBench. No blockers outstanding; the majors are all fixed or tracked.

Waiting for: Codex
