# Design: Paired Run

## Overview
One command starts a disposable PostgreSQL and one build of the Demo_Shop, places three orders in a real browser, and judges each order with the same rule. Follows ADR-001 to ADR-013. No AI is involved.

## Architecture
```mermaid
flowchart LR
  CLI[cli.ts] --> Check[check.ts]
  Server[server.ts on 127.0.0.1] --> Check
  UI[ui, built by Codex] --> Server
  Check --> Env[environment.ts]
  Env --> PG[(Disposable PostgreSQL)]
  Env --> Shop[Demo shop]
  Check --> Capture[capture.ts]
  Capture --> Browser[Chrome or Edge] --> Shop --> PG
  Capture -- read only --> PG
  Check --> Analyze[analyze.ts]
  Check --> Files[evidence.json, report.md, screenshots]
```

## Components and Interfaces
| File | Responsibility |
| --- | --- |
| `src/manifest.ts` | Validates the manifest and names the first bad field |
| `src/environment.ts` | Starts, resets and removes PostgreSQL and the app |
| `src/capture.ts` | Performs the flow once and records each stage |
| `src/analyze.ts` | Pure functions: links, rule, comparison, verdict |
| `src/report.ts` | Terminal and Markdown text |
| `src/check.ts` | Runs working, working, failing, then saves |
| `src/server.ts` | Local API and the built UI |

Shared types: `contracts/evidence.ts`. HTTP routes: `contracts/api.md`.

## Data Models
- One check is one folder: `mtool-output/<check_id>/` with `evidence.json`, `report.md` and one PNG per run.
- `evidence.json` keeps raw values. Labels such as `order_1` exist only in `comparison`.

## Verdict order
The first match wins: INCONCLUSIVE, UNSTABLE, BASELINE_FAILED, VIOLATION, PASS. A verdict about the app needs complete evidence and a stable, passing working case first.

## Correctness Properties
- **Property 1: Format is not value** - FOR ALL amounts, `900`, `"900"` and `"900.00"` are equal, and amounts that differ by 0.01 are not. **Validates: Requirements 4.1, 4.2**

## Error Handling
- App failure: recorded as evidence, usually INCONCLUSIVE, with the first app log line of that run.
- Mtool failure: `status: "error"`, no verdict, exit code 2.
- PostgreSQL, the app and the temporary folder are removed on success, failure and Ctrl+C.
- API errors use `{ error: { code, message } }`. Foreign Host or Origin headers get 403.

## Testing Strategy
- **Unit tests:** every verdict, link mismatch, missing row, late change, each missing manifest field.
- **Property-based tests:** 500 random amounts with a built-in loop, so no library is needed.
- **Integration tests:** server tests with a stub runner; `npm run acceptance` with a real browser and PostgreSQL.
