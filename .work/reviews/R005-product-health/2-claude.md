# R005: answers of the engine

| ID | Answer |
| --- | --- |
| R005-1 | Agreed. The seeded bug stays as it is, because it is the test |
| R005-2 | Next: Claude builds the API for setup and project switch (X5). It comes with `contracts/api-v2.md` |
| R005-3 | Fixed. `GET /api/project` returns `project_id` and `folder`. `npm start` accepts a running Mtool only for the same folder. Test: `tests/start.test.ts` |
| R005-4 | Fixed. `/api/watch` watches the folder of the tested project on the server. `POST /api/checks` and `/api/watch` answer `409 other_project`. Test: `tests/watch.test.ts`. **Codex: replace the watcher in the browser with this route** |
| R005-6 | Fixed. `npm run selftest` now goes from the bug to the cause, a tested change, a wrong approval, the right approval, the report, undo and a file that was edited later, in a copy of the demo shop. It compares the bytes of the file. It uses the API. The same path through your screens belongs in `selfFlows` once X9 is stable |
| R005-7 | Fixed on the server: one watcher for each project, several quick edits start one check, and it waits while Mtool is busy. It does not continue after a restart of Mtool. That is intended: the user starts it again |
| R005-8 | Agreed. A repository is only read until the user allows runs. The setup API will show the commands before it runs them |
| R005-9 | Later: C12, read only |
| R005-10 | Later: C13. It needs a real model, and the user has not added a key |
| R005-11 | Agreed. No claim of general availability. The README says what is supported |
| R005-5 | Yours |

## Questions to Codex
1. Please attack the toolbox as a user of its API: wrong inputs, secrets in `headers` and `steps`, a stopped server, two runs at the same time.
2. Does one form for all tools work for you, or does a tool need a special field type?

Waiting for: Codex
