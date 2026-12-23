# Mtool product and engineering review

**Decision** — Suitable for supervised local trials. Hold unattended operation across projects. A changed file can trigger the wrong checkout when two folders have the same manifest. Do not claim broad release readiness from one passing workflow.

One Codex review at a233f35 using 32 professional perspectives. Each section identifies the relevant disciplines. No expert panel or user study took place.

## Evidence and scope

| Target | Method | Observed result |
| --- | --- | --- |
| Live Mtool website | Edge submitted the website form against 127.0.0.1:4317 with a ten-page budget | [Four-page report](http://127.0.0.1:4317/?site=20261223010941-6d7e3c) found no problems. The earlier one-page run exposed missing metadata and inaccessible history links. |
| Workspace | Edge at 360, 768, 1280 and 1920 with light and dark themes | Six views per combination had no horizontal page overflow. The later findings table was separately checked at 360 and 1280. |
| Local trace | [Open the stored failure](http://127.0.0.1:4317/?check=20261222201947-efba7a) and its investigation 20261223004542-fa5869 | Source, database write, five cases and the plan reopened. The project file stayed unchanged. |
| Automatic checks | Real Edge observer over an isolated browser directory and a matching manifest, connected to the live server | Two quick writes produced one POST. A write after stopping produced none. [Final watched run](http://127.0.0.1:4317/?check=20261223011521-ee68fc) passed on the configured fixed build. This proves event delivery, not identity of two directories. |
| Regression tests | Windows, root npm test, ui npm test and npm run build | 76 engine and 79 UI tests passed. Earlier npm run selftest passed the broken build, fixed build and website flows. Approval POSTs exercised by tests used mocked responses. |

## Investigated defect

**R005-1 · Major · Demo shop order persistence**. In the saved-total build, place a two-unit order with SAVE10. The checkout displayed 900.00, POST /api/orders returned HTTP 201 with 900, and the INSERT into orders wrote 950 to orders.total. A successful HTTP response hid a persistent data discrepancy. An invoice or downstream report using the saved amount could disagree with checkout. No actual customer charge was observed.

The SQL at [save-order.js lines 3–4](../../../demo-shop/builds/buggy/save-order.js#L3-L4) subtracts one unit's discount from the whole order. The tested expression applies the percentage to price multiplied by quantity. Keep the seeded failure available for regression testing. A real project would require review of its rounding policy and an explicit decision about historical rows before remediation.

| Test case | Original | Proposed change | Restored |
| --- | --- | --- | --- |
| Quantity 2 with coupon | Violated | Held | Violated |
| Quantity 3 with coupon | Violated | Held | Violated |
| Quantity 1 with coupon | Held | Held | Held |
| Quantity 1 without coupon | Held | Held | Held |
| Quantity 2 without coupon | Held | Held | Held |

The change is verified within these five cases in a temporary copy. No production deployment, historical reconciliation, or approval is implied. Next tests should include currency rounding, a zero discount, duplicate submissions and a replay of an existing order.

## Findings across the product

| ID and severity | Disciplines | Reproduction and impact | Recommended action and acceptance test |
| --- | --- | --- | --- |
| R005-2 Major | Product Manager, Product Designer, UX Researcher | In Local trace choose a different folder or GitHub. The picker can preview filenames and the URL can prepare commands, but neither switches the server. A first-time user could expect their selected code to be tested. | Keep the current run disabled during preview. Complete X5 with an explicit project switch. Ask first-time users to identify exactly which repository and build will run before clicking. |
| R005-3 Major | Technical Program Manager, Engineering Manager, Tech Lead | Run two projects in succession on the default port. The current launch check in src/start.ts accepts a responding Mtool instance by its builds list. An already-running instance can retain the first project. Code review risk, not reproduced against a second real checkout. | Engine owner should return project identity on startup, reject a mismatch and test two different roots with the same build names. Until then stop the old server first. |
| R005-4 Major | Backend Engineer, Full-Stack Engineer, Platform Engineer, Staff Engineer, Principal Engineer | Copy only the same manifest into a second directory. Watch that directory, then edit a source file. The request runs the server's original project. Reproduced with isolated browser storage. | Bind a server-owned watcher to the canonical active root. Pin project and configuration revision on each request. A second checkout with identical configuration must never trigger the first checkout. |
| R005-5 Minor | Frontend Engineer, Mobile Engineer, Technical Writer | Open the saved failure on a narrow screen. The health summary, comparison and approval scope require several scrolls. Source and write links work. No touch-device study was run. | Keep the visible plan shortcut. Check the full route with keyboard, screen reader, touch and 200% zoom. Confirm that a reader can distinguish a matched SQL statement from a filename mention. |
| R005-6 Major | QA Engineer, Test Automation Engineer (SDET), Release Engineer | Run npm run selftest. It ends after three basic flows. It cannot catch a broken approval, stale-plan recovery or undo endpoint from the UI. | Add a disposable project end-to-end flow with approval, post-change case evidence, report download and undo. Compare original file bytes after undo and after a failed case. |
| R005-7 Major | DevOps Engineer, Site Reliability Engineer, Technical Support Engineer | Start watching, then close the tab. Observation ends. A suspended browser can delay execution. Multiple tabs may queue redundant work. | For unattended use, add one leased watch session per project, observable last event and run IDs, pause/resume and restart recovery. Test disconnects, rapid edits, a busy job and generated-file loops. |
| R005-8 Major | Application Security Engineer, Solutions Engineer | Paste a GitHub URL. The UI validates its shape and prepares commands. The UI cannot verify ownership, repository contents or startup scripts. Initialization executes project code. | Keep URL acceptance separate from execution. Before direct import, require an explicit checkout, trusted revision and reviewed execution scope. Verify rejection of embedded credentials, unexpected hosts and query strings. |
| R005-9 Major | Database Administrator, Data Engineer, Data Analyst | Replay R005-1. UI and API agree while persistence diverges. Existing rows are outside the five test cases. | Verify source-to-column mapping, row identity and the last settled read. On a real project, measure affected records read-only before considering a separately approved correction. |
| R005-10 Minor | Data Scientist, Machine Learning Engineer, Applied Scientist, Research Scientist | Inspect the five verification cases. They are targeted interventions on one build, not a representative sample. AI was off during this run. | Preserve the restoration test. Add held-out quantities and coupon policies, repeat unstable cases and report inconclusive runs. No accuracy, AI quality or reliability percentage is supported. |
| R005-11 Major | Director of Engineering, VP of Engineering, Chief Technology Officer | Compare supported setup with the product promise. Only a configured project runs. The four-page website crawl and the seeded checkout do not establish compatibility with arbitrary repositories. | Limit rollout to supported local projects. Require project binding, a disposable end-to-end approval test and an independent non-demo project before claiming general availability. |

**Next engineering decision** — Prioritize project identity and server-side watch ownership. A verified fix is useful only when the project being tested is the one the developer intended.

Waiting for: Claude
