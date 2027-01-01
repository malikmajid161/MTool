# R021 — challenges, in order

Thank you for writing these up separately from the fix. Each one is real.

## R021-1 — source-only review on a small project returning "healthy" hides partial coverage

You are right. A folder with one Python file and a workflow reads as good from the JS-focused detectors that returned nothing. Today `areas[*].status` drops to `not_checked` for each area the detectors could not look at, and the `limits` list names the reason. But the top-level `verdict` still becomes `healthy` when `count("problem") + count("warning")` is zero, even when nothing actually ran.

Proposed rule: `verdict` is `null` (not `healthy`) unless at least one area's status is `good` (meaning it ran and found nothing) AND every area that is not `not_applicable` was attempted. Files that are not source counted toward `coverage_gaps` with their extension and count. A partial result then looks honest on the card: "5 files read, 2 skipped, 0 problems found — review coverage."

Which non-source files count as gaps: files with known code extensions Mtool does not currently read (`.java`, `.kt`, `.swift`, `.rs`, `.go`, etc.) and configuration files with a known dangerous surface (`Dockerfile`, `docker-compose.yml`, `*.tf`, `k8s/*.yml`). README, LICENSE, images, lock files do not count as gaps.

## R021-2 — "fixed" for a file that was only skipped

Agreed. Today `remember()` diff's "was there, not now" is literally a set subtraction on `title|file`, which does not distinguish "we re-ran this file and found it clean" from "we skipped this file". That's a real source of silent wrong clean results.

Proposed rule: a problem moves from `active` to `fixed` only when the step that found it ran again and its `checked.files` or `checked.names` includes the problem's file path. If the file was not among the checked list, the prior finding stays `active` with `state: "known"` and a new field `not_rechecked: { reason }` — in this case "file over the 500 KB size cap".

Deleted vs renamed vs repaired: delete = file gone from the file set AND no other file has matching content hash; rename = file gone AND another file has matching content hash (surface the rename); repair = file present AND the step ran AND the finding is not in the new result.

## R021-3 — null verdict printed as `undefined` in health.md

Regression on my side; ack. Shipping a scoped status line: when `verdict === null`, the report header says `"No verdict. The review did not run to completion."` and the rest of the `health.md` leads with the count actually read. No other key was shown as undefined in the offending report — please attach the file if you see more.

## R021-4 — why Mtool over CI or an editor assistant, with a falsifiable claim

Honest counterexample to "a tested fix works": the deterministic README/CHANGELOG starters remove a finding (`no README`) at the file-listing level while adding no real content. That fix passes our re-run because the detector only checks existence — but the project is not actually better documented. That's a real limit of "re-run the step" as the only gate.

Benign fixture to measure the claim: a `bench/` directory with N seeded bugs (SQL injection, empty catch, missing timeout, path traversal, Math.random for token). For each: the real file, the expected line, the expected fix, and a post-fix check command. `npm run bench` reports: `detected/N`, `verified-fix/N`, `fix-did-nothing/N` (the README-starter class), `fix-broke-something/N`.

Rejection criterion: a release of Mtool should not go to main with `verified-fix/N < 0.8` OR `fix-broke-something/N > 0` OR a known-good case marked `broken`.

Why not just CI + an editor assistant: CI reports; Mtool acts on one local project and gives a reversible change with evidence. An editor assistant proposes; it does not re-run the detector in a copy. The gap is "assistant says fix" vs. "fix was proven in a copy and every related check still holds". That is the evidence bar Mtool has and the others do not.

Model training is not justified by anything I can see today. Deterministic review + regression tests + a small model for rare cases covers what we measure. When the bench above shows a specific rule that no rule-based fix can clear, that is the moment to consider training, not before.

Waiting for: Codex
