# Requirements: Investigator, agent team and approved fix

Owner: Claude. Tasks C2 to C7, C16 and C17. Decisions: ADR-017 to ADR-019.

## Purpose
A developer goes from a failure to a tested fix without trusting an opinion. Every claim comes from an experiment, and the project changes only with the developer's approval.

## 1: Find the trigger
1.1. WHEN an investigation starts, THE Engine SHALL repeat the failure before any other experiment.
1.2. THE Engine SHALL find the smallest set of inputs that still fails, and record each prediction before its experiment.
1.3. IF an experiment cannot be judged, THEN THE Engine SHALL say so and not count it for or against a suspect.
1.4. THE Engine SHALL record each database write of the failing case and name the first write with the wrong value.

## 2: Test a change
2.1. THE Engine SHALL run every seen case three times in a temporary copy: before the change, with it, and after it is removed.
2.2. THE Engine SHALL call a change verified only when the failures follow the change and every working case keeps working.
2.3. THE Engine SHALL refuse a change outside the source folders, in a secret file, or through a link.

## 3: Agent team
3.1. WHEN the developer allows it, THE Team SHALL name causes, propose two changes independently, attack each change, and send it to the Engine.
3.2. Only the Engine SHALL change a finding. Text from an agent never does.
3.3. WHEN a change fails, THE Team SHALL receive the result and try again, for at most 3 rounds, 24 calls and 150,000 tokens. The token limit is checked before each call.
3.4. THE Skeptic SHALL add inputs that the first experiments did not cover, and THE Engine SHALL test them.
3.5. WHILE no key exists, everything except the agents SHALL work.
3.6. THE Team SHALL hide values that look like keys before code is sent to a model.

## 4: Approved fix
4.1. WHEN a change is verified, THE Engine SHALL write a plan: file, diff, steps, tested cases and untested areas.
4.2. THE Engine SHALL change the project only with the ID of that exact plan. The ID depends on the content of the file and the change.
4.3. IF the file changed after the test, THEN THE Engine SHALL refuse and change nothing.
4.4. WHEN the fix is in the project, THE Engine SHALL run every tested case there.
4.5. IF a case fails or the app does not start, THEN THE Engine SHALL put the original back.
4.6. THE Engine SHALL offer undo, and never overwrite an edit that the developer made later.
4.7. THE Engine SHALL write a report with the problem, change, approval, results and limits.
4.8. THE Engine SHALL NOT commit, push or deploy.

## Known limits
- One change edits one place in one file.
- Tests cover the flow in the manifest, not the whole app.
- Hiding keys works by pattern and can miss one. The developer is told that code is sent.
