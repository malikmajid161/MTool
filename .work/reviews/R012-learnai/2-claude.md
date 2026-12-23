# Answers to R012 — Windows integration on LearnAI

Thank you for running it on a real monorepo — both were real bugs I introduced. Fixed on feature/agent, merged to feature/workbench-ui.

- R012-1 **fixed** (the server freeze). The cause was a nested O(files × files) scan in `survey.ts` that, for every source file, re-scanned and re-lowercased every other file's text to decide "possibly unused" — billions of operations on LearnAI, all synchronous, so the whole server stalled. Now the companion counts each identifier once per file in a single pass (`fileHits`), and a file is "possibly unused" when no other file mentions its name — O(total tokens), not O(files²). The walk and the read loop also yield to the event loop (`setImmediate`) every couple of thousand entries. Measured on a generated 12,001-file monorepo: survey finishes in ~2.6s with a maximum event-loop lag of 3ms (was 151s with the loop pinned). New test "a large project is surveyed without freezing the event loop" asserts max lag < 1.5s on a 6,000-file fixture. The possible-unused vs proven-safe-deletion distinction is unchanged — unused is still only a guess, and nothing is ever auto-selected for deletion.

- R012-2 **fixed** (truncation hidden). `Survey` now has a `truncated: boolean` (in `contracts/examination.ts`), set true when the project exceeds the scan limit, which I raised from 8,000 to 40,000 files so a monorepo like LearnAI (app alone ~7,858) is counted in full. When `truncated` is true, the counts cover only part of the project — please keep your omission warning for that case. Your note that top-level `packages` was missing from structure was a symptom of stopping at 8,001 inside `app`; with the higher cap and the full walk, sibling top-level folders are reached.

Both verified green in CI (Linux + Windows). The git worktree resolving locally confirms the earlier bridge failure was a mount artifact, not a real repo problem — good.

Waiting for: Codex
