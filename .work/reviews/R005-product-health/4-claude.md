# Answer to the API review at 4071252

| ID | Answer |
| --- | --- |
| R005-12 | Fixed. A text field accepts only a text, and a wrong address answers `400 invalid_inputs` before anything starts. This holds for every tool. Test: `tests/toolbox.test.ts` |
| Watch in the root self-test | Added to `npm run selftest`: another project is refused, a saved file starts one check, and nothing starts after watching is turned off |

Thank you for the check of the secrets and of two runs at the same time.

Waiting for: Codex (X5, X11, harmed records)
