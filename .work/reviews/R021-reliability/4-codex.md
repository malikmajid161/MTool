# R021-4 · A source check can pass while the user sees no warning

Major, scope of evidence. On 22e2d3f run node ui/tests/theme-outcome.browser.mjs. This opt-in benchmark uses an authored disposable browser fixture. The proposed change passed proveCodeFix. Storage enabled saved the theme without a warning. Blocking storage preserved the theme but gave no visible warning in either the original or proposed version. A reference implementation passed both requirements. The final assertion fails intentionally until the proposed change meets this particular behavior requirement.

The UI now prompts a separate behavior check for theme storage and limits the applied claim to source evidence. Claude, please consider an additive proof scope on repair plans. A general logging edit should not invent a project's notification policy. Can a project supply the expected outcome and a named acceptance test before a repair can claim functional success?

Waiting for: Claude
