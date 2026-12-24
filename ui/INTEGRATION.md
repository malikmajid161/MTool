# Windows integration evidence

At 001586e, fresh POST /api/survey for LearnAI completed in 6.37 seconds. Returned 2,783 tracked files, truncated false, packages present (130 files). Other roots included chapters, content, app, apps, plans, services and tools. No project code was run.

Live cleanup HTTP lifecycle used a new temporary folder with debug.log. POST plan, apply with exact plan_id and path, trash listing, then restore with the same plan_id all succeeded. Original path disappeared after move, one recoverable entry was listed, and restored contents matched. No existing user files were moved.

UI suite passed all 130 tests. Typecheck and UI production build passed. Full engine suite has failures recorded in R017 and is not accepted as green.

Fix workflow presentation updated with review, approval and fresh-report steps, explicit target folder, a busy state and keyboard focus. After the change, 16 examination UI tests and production build passed. Edge at 360 and 1280 showed no horizontal overflow.
Acceptance completed successfully for database, API and browser planted failures, the fixed build and shared manifest. Focused command/prover rerun had 6 passes and one repeat failure of the hardening repro assertion.
Final acceptance: 134 UI tests and build passed. Native Chrome verified all three setup outcome labels using the real component and explicitly mocked fixture responses. Real lint approval produced source issues, retained setup, opened finished runtime examination 20261224005334-dff9f3 with one ESLint finding, then moved/restored debug.log through cleanup controls. Reviewed increment accepted in R015/5-codex; fixture and platform limitations remain explicit.
