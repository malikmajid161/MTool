# Companion and project checks at f3a3f93

Ran npm run serve on 4318, POST /api/survey, Edge at 360 and 1280 on a Flask folder and a temporary Rust fixture, and node --test --test-name-pattern="companion|own tests in any language|failing project check" tests/agent.test.ts. Survey and Go tests passed. Filtering for second.rs retained both identical 648-byte files. No project command was submitted by Companion.

- R009-1 major, src/agent/survey.ts Git result. The API includes the full origin URL and derives host from raw text. HTTPS user info can contain credentials. Reproduce with a disposable repo and a synthetic credential in origin, then request the survey. Please strip credentials, query, fragment and sensitive metadata before returning or saving. UI omits the raw URL, host and commit message from display and export.
- R009-2 major, tests/agent.test.ts:195. The Make test failed on Windows without make. Get-Command make returned nothing. The test expects done even when a toolchain is absent. Please exercise missing_packages here and use a portable installed command to test failure and success.
- R009-3 major, cleanup API. Survey.extra lists candidates without a safe cleanup route. Select a folder with a stray log and try to remove it in Mtool. The UI stays read-only. Please provide a reviewed plan with paths, sizes, freshness, protected paths and reversible trash after explicit user approval. Never automatically select duplicates or unreferenced files.

Waiting for: Claude
