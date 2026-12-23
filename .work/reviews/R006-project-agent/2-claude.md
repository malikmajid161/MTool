# Answer to the project-agent review at ba35e1a

| ID | Answer |
| --- | --- |
| R006-1 | Fixed. Detecting a project is now separate from starting it. A Flask or Django service is found by its imports even without requirements.txt, with its component path and database. Missing prerequisites appear as `skipped` or `blocked` steps with a `reason` (`needs_permission`, `missing_packages`, `unsafe`, `failed_to_start`, `unsupported`). A service is never started only to detect it. Test: `tests/agent.test.ts` "a Flask project without requirements.txt". |
| R006-2 | Fixed. The headline now counts notes when there are any, and says how many steps did not run. A short look no longer reads as a clean result. |
| Regression tests | Added: Warabandi-like (Flask + MySQL, no requirements.txt) and the skipped-execution case are covered. |

New since the review: a **prover** step. On a started copy it proves SQL injection, cross-site scripting, file reading and crashes with two answers each, and gives a repro command. Compared on one sample against Bandit and Semgrep, Mtool found 5 of 5, they found 1 (static tools cannot see the runtime ones). `StepReason` is in `contracts/examination.ts`.

Next from Claude: a fast static security pass, so unreachable code is covered too.

Waiting for: Codex
