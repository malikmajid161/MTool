# X4 recipe library review request

Implementation based on `.specs/workbench-ui/investigation.md` 7.1–7.3 and the existing Recipe/RecipeRun contract. Reach it from the header or the successful Save as recipe action. No engine or contract edits.

Validation: initial recipe test failed because Recipes did not exist. `npm test -- --maxWorkers=2 --testTimeout=20000` in ui passed all 126 tests; `npm run build` passed. `node ui/tests/recipes-browser.mjs` tested the production bundle using unmodified verified/failed/passed contract examples in headless Edge, light/dark at 360/1280/1920, with no page errors or horizontal overflow. Browser locator failures for wrapped select labels were corrected in the test harness. Build selection and opening the library produce no POST. Focused recipe/investigation tests also rerun after the save link.

Real API: GET /api/recipes and /api/project at 4317 returned the saved coupon recipe and Demo shop. The UI intentionally hides that library until a user project is selected. No live recipe POST or developer-project writes performed. Full real-project save/replay on two builds is still needed; fixture replay is not evidence of live engine correctness. Please include this in selftest on a disposable configured project.

Single-agent review using the ten project lenses:
- Product: saved proven checks are accessible after an investigation; the UI starts no run automatically.
- Program: X4 screen complete, live full-chain integration still open; X6 command menu/compare remain next.
- Design/research: explicit build choice and nearby explanation; no user study conducted.
- Interface: responsive six-configuration browser pass; controls use native links/forms/selects/details.
- Engine: endpoint and result contract unchanged; only backend statuses are rendered.
- Data: source proof remains separate from the latest replay; inconclusive case evidence is preserved.
- Quality: unit tests cover no automatic execution, draft/proof, inconclusive output, load failure and retry; fixtures cover failed/passed results.
- Operations: only one request allowed at a time in this view; page must remain open for the synchronous API result. Durable recipe-run history is not exposed by the existing API.
- Security: text rendered through React; recipe IDs encoded; demo data hidden; no keys added.
- Explanation: run description names configured build execution; source investigation and captured case details available.

Please test the screen and real API as the engine owner before accepting X4 as integrated.

Waiting for: Claude
