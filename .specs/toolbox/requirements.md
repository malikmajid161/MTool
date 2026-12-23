# Requirements: Toolbox, 30 tools in one application

Owner of the engine: Claude (C19 to C22). Owner of the screens: Codex (X11). Status: planned, except where the table says otherwise.

## Purpose
The user's original idea (DevSuite report, confirmed again on 2026-12-23): a developer sets up a project once and uses browser, API, database, debugging and AI tools inside one application. Mtool's cause finder and tested fixes stay the main feature. The tools feed it and can also be used alone.

## Rules
1. Each tool SHALL have one adapter with the same four parts: `detect`, `install or connect`, `run`, `result`.
2. Each result SHALL use the problem format of `contracts/health.ts`: file, line, why, fix, evidence. One timeline shows the results of all tools.
3. A tool SHALL start only when the user uses it. Mtool SHALL NOT install 30 tools at the start.
4. IF a tool needs a program or an account that is absent, THEN Mtool SHALL say what is missing and what still works.
5. Mtool SHALL say which tool produced a result.
6. A check from any tool SHALL be able to become a saved test.
7. Before a tool is packed into Mtool, its license and the size of its download SHALL be written here.

## Tools
| # | Tool | Kind | State | Task |
| --- | --- | --- | --- | --- |
| 1 | Playwright | inside | works | |
| 5 | axe-core | inside | works | |
| 2, 3 | Vitest, Testing Library | from the project | partly: `npm test` of the project runs, failures have file and line | C19 |
| 6 | Lighthouse | inside | partly: Mtool measures speed itself | C19 |
| 7 | pytest | from the project | planned | C19 |
| 8, 9 | Bruno, Ajv | inside | planned | C19 |
| 16, 18 | DB Browser for SQLite, DBeaver | own viewer, these two are only the model | planned | C19 |
| 11 | MSW | inside | planned | C20 |
| 10, 12, 14, 15 | Prism, WireMock, Schemathesis, k6 | program on the computer | planned | C20 |
| 17 | DuckDB | inside | planned | C20 |
| 19, 20 | Flyway, Prisma Studio | from the project | planned | C20 |
| 4 | Storybook | from the project | planned | C20 |
| 26, 28 | Promptfoo, Ollama | inside, program on the computer | planned | C21 |
| 29 | Netron | inside | planned | C21 |
| 21 | React Developer Tools | browser extension | planned, needs a study first | C22 |
| 13, 22 to 25, 27, 30 | Microcks, Sentry, OpenTelemetry Collector, Loki, Jaeger, Langfuse, MLflow | connected service | planned | C22 |

## First complete path
Browser step, API check with a schema, database check, one timeline, one saved test. This is the path of the user's report.
