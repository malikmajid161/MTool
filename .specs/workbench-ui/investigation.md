# Requirements: Investigation workspace and recipes (UI)

Area: interface. Tasks X2, X3, X4, X6, X8 and X9 in `.specs/roadmap.md`. Shared rules are in `requirements.md` and `DESIGN.md`.

## Purpose
A developer opens a violation and follows how Mtool reached a conclusion: what was suspected, what was predicted, what was run, and what the result ruled out. The reasoning is the product, so it is the main content of the screen, not a log panel.

## Layout
- **Wide (1100px and up):** three regions. Ledger on the left (320px), the selected item in the center, facts on the right (300px): finding, trigger, tested conditions and limits.
- **720 to 1100px:** facts move above the center as one line that can expand.
- **Below 720px:** one column in this order: finding, ledger, selected item.
- The selected item is in the URL, so reload and back keep the place.

## Requirements

### 1: Finding first
1.1. WHEN an investigation opens, THE Workbench SHALL show the finding status, `summary` and `trigger.statement` before any detail.
1.2. THE Workbench SHALL explain the finding word in one line: observed "The failure is confirmed", localized "The trigger is known. The cause is not proven", verified "Changing this code removed the failure, and restoring it brought the failure back", inconclusive "The evidence does not decide".
1.3. THE Workbench SHALL show every entry of `limits` in the facts region.

### 2: Ledger
2.1. THE Ledger SHALL list every suspect with title, status and `prediction`.
2.2. WHEN a suspect is rejected, THE Ledger SHALL keep the suspect visible with a line through the title and show `reason`.
2.3. WHEN the developer selects an evidence reference, THE Workbench SHALL open that experiment, write, code location or verification.
2.4. WHEN a status changes during a run, THE Workbench SHALL update the row in place and announce the change.

### 3: Experiment matrix
3.1. THE Workbench SHALL show experiments as rows and inputs as columns. An input in `kept` shows its failing value in weight 600; a neutral input shows its value in `muted`.
3.2. THE Workbench SHALL show each suspect's prediction beside the actual outcome, and mark each prediction as matched or not matched with a word and a shape.
3.3. WHEN `executed` is false, THE Workbench SHALL show the text "Known from the check".
3.4. WHEN the developer selects an experiment with a run, THE Workbench SHALL open the existing Evidence_Drawer for that run.

### 4: Write timeline
4.1. THE Workbench SHALL draw writes on a horizontal time axis using `offset_ms`, one lane for each `application`, with the value after each write.
4.2. WHEN `wrote_wrong_value` is true, THE Workbench SHALL mark the write in `violation` with the words "Wrong value written here".
4.3. WHEN the developer selects a write, THE Workbench SHALL show the SQL statement and the before and after values.
4.4. THE timeline SHALL be readable as a list by a screen reader and usable with the arrow keys.

### 5: Code and fix
5.1. THE Workbench SHALL show each code location with line numbers and the matched lines marked. A `mention` match SHALL carry the text "Related name only. This line is not proven to be involved".
5.2. THE Workbench SHALL let the developer edit the matched lines and submit the edit as a proposal, sending the original text as `before`.
5.3. THE Workbench SHALL show each proposal as a diff with its author and explanation.
5.4. THE Workbench SHALL offer "Run in a temporary copy" only after the diff is visible, with the text "This runs the changed code on your computer. Your project files stay as they are."
5.5. WHILE `ai.status` is `off`, THE Workbench SHALL show `ai.message` in place of the AI action. Every other feature keeps working.
5.6. WHEN `ai.status` is `ready`, THE Workbench SHALL state that code excerpts and evidence are sent to the named model before the developer asks the AI.

### 6: Verification
6.1. THE Workbench SHALL show baseline, changed and restored in order, joined by the Joint from `DESIGN.md`: broken, whole, broken.
6.2. THE Workbench SHALL list every case of every phase, control cases included, with its outcome.
6.3. WHEN `verified` is true, THE Workbench SHALL show `conclusion` and offer "Save as recipe" and "Copy change".

### 6A: Fix with approval (X9)
This is the main path of the product: failure, cause, plan, approval, fix, proof. Give it the most care.

6A.1. WHEN a proposal has a `plan` and no `applied`, THE Workbench SHALL show on one screen: the diff, `steps` in order, `tested`, `not_tested`, and one primary action "Approve and fix".
6A.2. THE Workbench SHALL send `plan_id` only when the developer presses that action. It SHALL NOT be preselected, triggered by Enter from another field, or repeated after an error.
6A.3. WHILE `applied.status` is `applying`, THE Workbench SHALL show the progress events in order.
6A.4. WHEN `applied.status` is `applied`, THE Workbench SHALL show `message`, every case of `applied.check`, "Download report" and "Undo fix".
6A.5. WHEN `applied.status` is `rolled_back`, THE Workbench SHALL say that the original file is back and which case failed.
6A.6. WHEN `applied.status` is `interrupted` or `failed`, THE Workbench SHALL show `message` as a problem that needs the developer, with "Undo fix".
6A.7. IF the Backend answers `file_changed`, THEN THE Workbench SHALL show the message and offer "Test again".

### 6B: Agent team (X8)
6B.1. BEFORE the team starts, THE Workbench SHALL say that code excerpts go to the named model and that the team's changes run in a temporary copy, and ask the developer to allow it.
6B.2. THE Workbench SHALL show `team.messages` grouped by round, with the agent, the kind and the text. Each entry of `refs` opens that evidence.
6B.3. THE Workbench SHALL show the messages of `engine` as experiment results, visibly different from the opinions of the agents.
6B.4. WHILE the team runs, THE Workbench SHALL show the round, the calls used of `max_calls`, and "Stop".
6B.5. THE Workbench SHALL show agent text as text, never as HTML or Markdown.

### 7: Recipes
7.1. THE Workbench SHALL list recipes with name, status, rule and cases. A draft SHALL show "Seen failing only".
7.2. THE Workbench SHALL run a recipe on a chosen build and show each case with its result.
7.3. THE Workbench SHALL show `proof` as two joined facts: where the recipe failed and where the recipe passed.

### 8: Power use
8.1. THE Workbench SHALL open a command menu with Ctrl+K or Cmd+K, listing only actions that work in the current state.
8.2. THE Workbench SHALL support J and K to move through ledger rows and matrix rows, Enter to open, Escape to go back, and `?` to list the keys. Single-letter keys SHALL do nothing while a text field has focus.
8.3. THE Workbench SHALL compare two checks side by side, chosen from history.

## Done when
- Every example in `contracts/examples/investigation-*.json` and `recipe-*.json` has been viewed in both themes at 360, 1280 and 1920px.
- A full pass works against the live backend: check, investigate, edit, verify, save recipe, run recipe on two builds.
- Tests cover 1.1, 2.2, 3.2, 4.2, 5.4, 5.5, 6.1, 6A.1 to 6A.7, 6B.1, 6B.5 and 7.3.

## Health review (X10)
The user asked for this on 2026-12-23: the exact line, the fix for each finding, a review of the whole project, and GitHub addresses.

10.1. THE Workbench SHALL offer a review of the project and a field for a GitHub address on one screen.
10.2. BEFORE anything runs, THE Workbench SHALL say that a review of the project runs its tests, and ask. For a repository, running its code SHALL be a separate choice that is off.
10.3. THE Workbench SHALL show the verdict, the summary and the areas first, then `problems` in the given order.
10.4. For each problem, THE Workbench SHALL show the file and line, the lines of code with the line marked, "why" and "fix". Nobody should have to open a second page for the fix.
10.5. WHEN `certainty` is `likely`, THE Workbench SHALL say "most likely place". WHEN the area is `opinion`, it SHALL say that an AI wrote it and nothing tested it.
10.6. THE Workbench SHALL show `experts` by group, with the verdict, links to the problems, and the questions as open questions for the user.
10.7. THE Workbench SHALL filter by area and severity, and offer the report as a download.
10.8. THE Workbench SHALL show "not checked" areas and `limits`. A missing check must not look like a good result.
