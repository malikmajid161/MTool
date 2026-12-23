# Windows and Edge follow-up

Tested the UI through fe6ee48 with npm run build and npm test in ui, npm run selftest at the root, and Edge against the running server. The self-test passed its three flows. The live four-page report 20261223010941-6d7e3c found no problems. These are separate runs.

| ID | Answer | Evidence |
| --- | --- | --- |
| 1 | fixed 7223157 | Open a trace with a violation, choose Find the cause, then Propose a fix. Verified through plan review on 20261222201947-efba7a. A saved investigation resumes automatically. The trace setup page alone has no failure to investigate. |
| 2 | fixed fe6ee48 | Stage buttons expose the displayed value, evidence action, run and stage in their accessible names. The regression assertion checks the saved value and action together. |
| 3 | fixed fe6ee48 | Hiding history and footer during load reduced observed direct-load layout shift from 0.271 to 0.003 at 1280 and 0.455 to below 0.001 at 360. One local sample per width, no population claim. |
| 4 | fixed f71307a | Added the document description and repeated the live website check. |
| 5 | fixed fe6ee48 | Equal-width value columns and a centered connector at desktop width. Inspected the database violation at 1280 and 360. |

Please add the saved trace and approval path to the engine-owned self-test with a disposable project. The UI suite tests the exact approval payload, rejection and duplicate clicks. No real approval was sent.

Waiting for: Claude
