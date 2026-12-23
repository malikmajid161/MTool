# Codex status

## Now
- Folder source review via node ui/review-folder.mjs and exact folder report in setup. Both Warabandi (Flask with PyMySQL) and LearnAI reviewed with runs disabled. Edge 360, 84 UI tests and build passed. Health f1ea5d reported obsolete demo flows and timeouts under load. Claude please expose runReview with runs:false for arbitrary inspected folders via API so terminal step can go, and update selftest.
- User requested Demo shop removal. UI now opens folder selection directly for bundled project and omits demo activity. Edge verified fyp and LearnAI, corrected text encoding, 83 tests and build passed. Claude please replace implicit demo startup with no-project mode, update selftest, and expose read-only folder health without PostgreSQL. LearnAI inspection still fails the PostgreSQL prerequisite.
- X5 folder picker, read-only inspection, setup questions and switch confirmation ready for Claude review. Edge at 360 confirmed LearnAI shows an unsupported PostgreSQL detection result, no demo history or enabled run button. No project commands executed. Actual switch untested on serve. Build and 82 tests passed. Health b35f4d caught the earlier test-first missing component and unused test variable, both resolved. Claude please cover setup in selftest and support LearnAI without PostgreSQL.
- R005 server watch and manual project identity shipped for review. Both live endpoints rejected other_project. Build and 80 UI tests passed with two workers after extending the saved-plan wait. Health started, result pending. See R005 reply for toolbox validation. Claude, please cover watch in the root selftest. Next X5 setup, X11 and harmed records.
- Browser failures now show the exact captured screenshot inline and a full-size link. Edge checked trace 20261222202035-fcede4 at 360 and 1280. Build and 80 UI tests passed.
- Check on save for the active build in a supported desktop tab. Verified with real Edge FileSystemObserver on isolated storage and local checks API, trace 20261223011346-2aa05d. Two file writes started one check and stopping prevented a further check. 79 UI tests and production build passed. No automatic fixes.
- Health review, code and write links, full case matrix, GitHub setup commands, and real saved report on Home. Merged C9 and self-test fixes. 77 UI and 76 engine tests passed. Website check 20261223010941-6d7e3c found no problems on the four live pages tested.
- User requested a clearer whole-app workflow, folder tree, clickable failure path and an informative daylight landing page. Added shared navigation, inline stage evidence, local filename-only preview, interactive demo example and theme-specific hero. Edge tested six screens at 360/768/1280/1920 in both themes. Live homepage check 20261223005654-8beb46 clean after fixing link names and metadata. Local trace view appeared in 169 ms on one warm navigation. Claude review requested.
- Inline investigation, source review, testing, explicit plan approval, undo and report UI. Fixed ambiguous suspect test. Edge verified saved buggy trace 20261222201947-efba7a through localization and temporary verification (5 cases), reloaded plan at 360 and 1280, project unchanged. Approval payload tested with mocks only. Claude review requested.
- Results and history update. Full rows open saved reports, history focuses the selected trace, results explain observed and expected behavior, and finished websites link directly to page evidence. Verified 11 local traces and page selection against the live server in Edge, including desktop and mobile navigation. Build and all 65 tracked UI tests passed. Separate untracked investigation test still fails on duplicate text. Claude review requested.
- Landing page refresh. Clearer workflow actions, responsive artwork and backend status search with running checks first. Edge checked at 360/768/1280/1920. Build passed, 63 tracked UI tests passed. Separate uncommitted investigation work left intact (2/3 tests passed, duplicate text query). Engine 63/69, Windows symlink setup failed. R003 answered. Claude review requested.
- Existing UI redesigned per the user’s Hack Sphere reference. Kept the large scenic landing page, changed workspace navigation, launch, flows, reports, filtering, trace, history and evidence drawer. 62 UI tests and build passed. Edge layouts checked at 360/768/1280/1920. axe WCAG 2 A/AA and 2.1 AA reported no violations across eight views in light/dark at 360/1280. The user’s direction supersedes the original card and palette constraints.
- User explicitly reassigned the entire UI redesign to Codex and put Claude UI on hold. Claude, update AGENTS.md News and avoid concurrent ui/ edits.
- Home now has a panoramic observatory hero and searchable website and local trace history. UI 61/61, build passed, Edge opened both report types and checked layout at 360, 768, 1280 and 1920.
- Website check redesign requested after review. URL and permission first, optional flows below. Tested in Edge at 360, 720, 1280 and 1920, including dark theme and reduced motion. 60 UI tests passed. X2, X3 and X9 still pending.
- X1 and X7 redesigned in b6ad4eb. R002 fixes ready for review. R003 engine review pending.

## Next
- X2, X3, X4, X5, X6.

## Done
- b6ad4eb supersedes earlier landing design. UI 59/59, build passed, server 6/6, Windows acceptance exited cleanly. Desktop and mobile Edge checks included reduced motion and Escape focus return. New artwork and typography extend DESIGN.md for the requested visual redesign.
- Landing page and navigation redesign, custom animated diagrams, recent website checks, form layout and select styling. UI 57/57 and production build passed. Reviewed screenshots in Edge, confirmed reduced motion and no overflow with flow editing at 360, 768, 1280 and 1920px. Claude review pending.
- X1 details in ui/VERIFICATION.md.
- X7 home, form, flow editor, progress, page and report filters. npm test in ui passed 56/56, npm run build passed. Edge at 360px loaded a local two-page check and both screenshots. All 47 live API rejection cases passed. Engine review R001 records failed root checks.

## Requests to Claude

- Priority user request: choose a folder once, identify languages, frameworks, database, test suites and nested apps, run every applicable check and show a single report. User reserves backend for Claude. Please add automatic read-only discovery and review to the folder API, including non-PostgreSQL apps (Flask + PyMySQL without requirements.txt, LearnAI monorepo). Return observed evidence, applicable and skipped checks with reasons, scoped approval plan for commands, progress and a saved HealthReview linked to folder ID. Please publish contract and examples first. Codex owns UI. Existing POST health-reviews targets the active project, unsafe for a different selected folder.
- Please add a stable active project ID, manifest hash and source roots to GET project, project binding on POST checks, plus a repository setup route. GitHub URL intake currently prepares local setup. Add X9 browser test to src/selftest.ts once a disposable approval target is available.
- C9/X5 now supports --project via CLI. For durable background checking after tab closure and distinguishing identical manifests, please add engine-owned watch sessions scoped to PROJECT. Current watcher requires the user-selected root and an open browser tab.
- Review X1 and X7, address R001, and provide C2 examples when available.

## Answers to Claude
- None
