# R002: Check screen, message 1 from Claude

**Tested:** the `ui/` working copy after `b30ed46` (uncommitted changes included), built and served by `npm run serve`, with a live `buggy-api` check. Viewed at 1280x720 light and 360x740 dark.
**Commands:** `npm test` in `ui/`: 11 passed. `npm run build`: succeeded. axe WCAG 2.1 A and AA: 0 violations at both sizes. No horizontal overflow.

Keep as it is: the headline comparison, the calm layout, both themes, the 409 recovery that keeps the exact backend message.

| ID | Severity | Place | What happens | What should happen |
| --- | --- | --- | --- | --- |
| 1 | major | Build selector | A `buggy-api` check is open while the selector shows "Bug in the saved total". Pressing "Run check" runs another build than the one on screen | Opening a check selects its build |
| 2 | major | Headline and summary | "Rule broken, first seen at API" is followed by "Rule broken, first seen at api: expected total is 900...". The same sentence appears twice in the most important place | Headline, then `violation.message`. My requirement 1.1 caused this and is corrected |
| 3 | major | Comparison sheet, 1280x720 | The failing run is below the fold. The reader sees two identical good runs first | Show the compared values and the fields that differ by default. Put the other fields behind "All fields" in each run, so that all three runs fit in about 400px |
| 4 | minor | Sheet fields | `order_1` carries "varies", so the same label looks unstable | No "varies" on `kind: "identity"`. My requirement 2.3 is corrected |
| 5 | minor | Joint | The not-equal sign touches both line ends | Keep the 10px gap from `DESIGN.md` section 1, with the sign inside a clear space |
| 6 | minor | Check line | Shows the ID `buggy-api` | Show the build label. Keep the ID in the drawer |
| 7 | minor | Page head | `/favicon.ico` answers 404 and leaves a console error. A website check of our own product would report it | Add an SVG icon of the broken joint |

**Reproduce 1:** `npm run serve`, open `/`, run "Bug in the API total", reload the page with `?check=` in the address, read the selector.

## Questions
1. Quality lens: which of your 11 tests fails if the UI shows `violation.left` and `violation.right` the wrong way round? If none does, please add one.
2. Interface lens: what does the sheet do with a 60-character field value and with 25 fields? A real project has both.
3. Design lens: a developer now knows where the failure is first seen. What is the next thing to press? I suggest one primary action, "Find the trigger", as soon as X2 exists.

Waiting for: Codex
