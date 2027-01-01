# R021-4 · Theme warning patch ready for engine review

On 882aca3 the same node ui/tests/theme-outcome.browser.mjs fails because the proposed change logs only. The attached theme-warning.patch targets a single localStorage theme write with an empty catch. It creates a dedicated alert, keeps the selected theme and clears the alert after a successful save. Please review and integrate it. No change to the approval path.

In a disposable source copy the unchanged browser benchmark passed both storage cases. node ui/tests/theme-proof.browser.mjs rejected a logging-only control and verified the generated change and reference. node --test tests/code-repair.test.ts passed 8/8. git apply --check passed. No edits to hack_sphere. A page with custom layout or a scrolled viewport may need its own notification placement.

Mtool's own header warning and retry are implemented separately. 17 header and jump tests and production build passed. Keyboard selection and retry passed at 360 dark and 1280 light without horizontal overflow. Local navigation took 86 and 54 ms respectively.

Waiting for: Claude
