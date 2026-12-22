# Workbench verification

Verified locally on 2026-12-23 in Chromium, against the local backend and production assets.

## Done when

- [x] Every verdict, running, error and empty viewed in light and dark at 360, 1280 and 1920 CSS pixels. Also viewed violation-api, violation-database, violation-browser, violation-late-change and violation-not-saved. Total: 78 combinations, with browser screenshots and DOM/layout measurements; no horizontal overflow. Temporary viewport overrides were reset.
- [x] `npm run build` succeeds, including strict TypeScript checking. Production assets served by the backend were opened and exercised.
- [x] Acceptance tests cover 1.2, 2.3, 3.1, 4.3 and 4.5. Additional tests cover all three first-broken stages, ordered stage results, removed changed fields, result-fetch retry after done, and backend-unreachable recovery.

## Live checks through the UI

| Build | Check ID | Backend result |
| --- | --- | --- |
| buggy | 20261222194128-a2088b | VIOLATION, first seen at Database; 900 and 950.00 |
| fixed | 20261222194308-72e7ac | PASS, every rule held in all three runs |

Both checks were started with the UI Run check action. Observed ordered SSE progress, disabled start/build controls during execution, automatic final-result loading, and newest-first history. Reload preserved the selected check ID in the URL.

## Evidence and accessibility

- Opened each Browser, API and Database drawer for all three live runs. All browser screenshots loaded. Verified request/response, SQL, parameters, readings, raw order IDs, link basis and related logs.
- Copy SQL, Copy response and Copy raw ID confirmed Copied. Checked keyboard activation, drawer initial focus, Tab/Shift+Tab containment, Escape and focus return.
- Late-change fixture marks backend-provided saved_total; a unit regression verifies removed fields remain visible as Missing. Inconclusive fixture displays No log line contains this order ID.
- Compared violation values use 32px text. Headline proof and limitation fit above the fold at 1280×720. Below 720px, stages stack and joints are vertical.
- System dark theme responds to the emulated system preference. Reduced motion disables joint animation. Those emulations were cleared after testing.
- Backend strings use text rendering. Application/fonts load locally; no external font service is required.

## Review and fixes

| Before | After | Why |
| --- | --- | --- |
| Minimum page width could overflow beside scrollbars | Content and selects shrink within the viewport | No horizontal page scroll at 360px |
| Scaled joint changed its gap and offset | Full and compact SVG geometry keeps a 10px break and 6px offset | Match DESIGN.md |
| First-broken label shifted a compared value | Label follows the primary value | Align compared values |
| Contract requests needed fallback presentation | Use error.check_id and database.changed_fields | Backend owns identities and differences |
| One failed result fetch could strand progress | Retry progress can reload the result and clear recovered errors | Recover after interrupted requests |
| Data flow and screen rendering shared one component | useWorkbench owns check lifecycle | User-selected structure refactor |

## Limits

- Screen-reader speech was not manually checked with NVDA or another assistive reader; live-region semantics and keyboard behavior were checked.
- Firefox, Safari and physical mobile devices were not tested.
- The 409 conflict and interrupted-result cases were verified with automated mocked responses. The two completed checks above used the real backend. Other verdicts and variants used the real contract examples, not separately induced backend failures.
- Local screenshots, contact sheets and detailed layout metrics are ignored artifacts in `ui/test-results/`; they are not shipped in the application.
