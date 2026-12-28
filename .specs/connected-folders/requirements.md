# Connected folders

## Problem the user asked for

"Tu bas ik folder connect ho jae tu is ka kaam suru ho jana chahiye — ik time pe multiple folders ko bhi dekhne ki capabilities rakhna chahiye. Aisa project banao kabhi kisi nai socha bhi na — background, notifications." (2026-12-28)

Developers keep a project folder open while working. When they add a lot of files, rename things, or install a new dependency, a static reviewer must notice this and re-check — without them running a command. Several projects at once is normal.

## What a successful run looks like for the developer

1. They pick a folder in the UI and tick "Allow runs" if they are OK with tests being run in a copy.
2. Mtool runs a review immediately and shows the result, grouped by area, with every check clickable to see what was looked at.
3. The folder stays connected. The next time it changes a lot — five new source files, ten changes in total, or a change to a key file (dependencies, configuration, Dockerfile, workflow, `.sql` / `.prisma`) — Mtool runs the review again by itself.
4. When a run finishes, the developer gets a native desktop notification if they want one. Clicking it opens the report.
5. Mtool survives a restart: the folder is still connected and the last saved result is still there.
6. Several folders can be connected at the same time, but Mtool only runs one review at a time so the laptop stays usable.

## Non-goals

- Mtool does not track live editing or every keystroke. Live per-file line checks are the Live watch feature, not this one.
- Mtool does not change the developer's project without their approval.

## Scope (what the engine owns)

- `POST /api/workspace {folder, allow_runs?}`, `POST /api/workspace/remove`, `GET /api/workspace`, `GET /api/workspace/events` (SSE, snapshot first).
- Each folder is stored under `<output>/workspace/<hash>.json`: state, permission, snapshot of the last finished examination.
- A "big change" is five new source files, ten total changes, or one key file (`big-change.ts`).
- The folder must be quiet for three seconds, with at least thirty seconds between automatic examinations.
- `Jobs.runWhenFree("examination")` ensures one examination runs at a time across all connected folders.
- Desktop notifications use the OS (Windows toast via PowerShell, `notify-send`, `osascript`). No install.
- Project code runs only when `allow_runs` was ticked — otherwise `runs: false` is passed to the review.

## Scope (what the UI owns)

- `ui/src/ConnectedFolders.tsx` on the Projects page. Add, list, and disconnect folders. One form with "Check again by itself after big changes" on by default. Every check opens to its files and findings, and a finding opens its place in the report.
- A "Desktop notifications" toggle. Live steps ("What Mtool did") appear as they happen.

## Invariants

- The folder path is the identity. Case and symbolic links are resolved.
- A big-change trigger does not run while another examination is running — it waits.
- A restart that finds an unfinished first examination re-runs it.
- A later RULES-hash different from the saved one means the cache is invalidated.
- A folder that cannot be read stays listed with its error; it is not silently dropped.

## Tests that prove it (listed)

- `tests/workspace.test.ts` — connect, snapshot, big-change trigger, persistence after restart, notifications on/off, multi-folder single-job behaviour, invalid path error.
- `tests/connected-folders.browser.ts` — a real browser (Playwright) adds a folder, copies many files into it, waits for the automatic re-check, and opens a new finding; also runs on Windows.
- `.github/workflows/windows.yml` — the browser scenario on Windows, with screenshots as evidence.

## Known limits (honest)

- Two Mtool servers started on the same output folder both watch; use one at a time.
- `fs.watch` on some platforms coalesces very large bulk copies; the snapshot diff catches them, but a few seconds of lag is normal.
