# Requirements: Toolbox, 30 tools in one application

Owner of the engine: Claude (C19 to C22). Owner of the screens: Codex (X11). Status: the engine of all 30 tools is built and tested. The screens (X11) are open.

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
"Tested with" names what the automatic test `npm run tools:acceptance` uses on GitHub for each change. Linux runs everything. Windows runs all except the services, k6, the Collector, recording and MySQL.

| # | Tool | Id | How Mtool uses it | Tested with | License |
| --- | --- | --- | --- | --- | --- |
| 1 | Playwright | `playwright`, `playwright-record` | inside | real browser, also recording | Apache-2.0 |
| 2 | Vitest | `vitest` | from the project | real program | MIT |
| 3 | Testing Library | `testing-library` | installed on first use | real library | MIT |
| 4 | Storybook | `storybook` | from the project | real program | MIT |
| 5 | axe-core | `axe` | inside | real library | MPL-2.0 |
| 6 | Lighthouse | `lighthouse` | installed on first use, 20 MB | real program | Apache-2.0 |
| 7 | pytest | `pytest` | from the project, else installed | real program | MIT |
| 8 | Bruno | `bruno`, `bruno-collection` | own sender with Bruno's file format, Bruno CLI for collections | real CLI | MIT |
| 9 | Ajv | `ajv` | inside | real library | MIT |
| 10 | Prism | `prism` | installed on first use | real program | Apache-2.0 |
| 11 | MSW | `msw` | installed on first use | real library | MIT |
| 12 | WireMock | `wiremock` | installed on first use, needs Java | real program | Apache-2.0 |
| 13 | Microcks | `microcks` | a server of the user | real server | Apache-2.0 |
| 14 | Schemathesis | `schemathesis` | installed on first use, needs Python | real program | MIT |
| 15 | k6 | `k6` | program on the computer | real program | AGPL-3.0, never bundled |
| 16 | DB Browser for SQLite | `sqlite` | own viewer, read only | real file | |
| 17 | DuckDB | `duckdb` | installed on first use | real library | MIT |
| 18 | DBeaver | `database` | own viewer for PostgreSQL and MySQL, read only | real servers | |
| 19 | Flyway | `flyway` | own reader: runs the files on an empty PostgreSQL and compares the history | database made by the real Flyway | |
| 20 | Prisma Studio | `prisma-studio` | from the project, versions 6 to 8 | real program, version 8 | Apache-2.0 |
| 21 | React Developer Tools | `react` | own inspector through React's official hook | real React 19 page | |
| 22 | Sentry | `sentry` | account of the user | **test server only**, built from the documentation | |
| 23 | OpenTelemetry Collector | `opentelemetry`, `opentelemetry-requests` | own receiver, and the Collector when it is installed | real Collector | Apache-2.0 |
| 24 | Loki | `loki` | a server of the user | real server | AGPL-3.0, never bundled |
| 25 | Jaeger | `jaeger` | a server of the user, 2.x | real server | Apache-2.0 |
| 26 | Promptfoo | `promptfoo` | installed on first use, 36 MB | real program with a local model | MIT |
| 27 | Langfuse | `langfuse` | account of the user | **test server only**, built from the documentation | |
| 28 | Ollama | `ollama` | program on the computer | real server and a small model | MIT |
| 29 | Netron | `netron` | installed on first use, needs Python | real program | MIT |
| 30 | MLflow | `mlflow` | a server of the user | real server | Apache-2.0 |

16, 18, 19 and 21 are Mtool's own work. The desktop programs of the same name cannot run inside another application, so Mtool offers their main use and does not claim to contain them.

## Safety
- Databases refuse changes by themselves: read-only transactions, one command for each question. Prisma Studio is the exception, and its text says so.
- k6 and Schemathesis send many requests. An address outside this computer needs the user's confirmation.
- Secrets are replaced in the inputs, the result, the messages and the files of a project check.
- Installed tools have fixed versions and live in Mtool's folder, never in the project.

## First complete path
Browser step, API check with a schema, database check, one timeline, one saved test. This is the path of the user's report. It works: a project check runs any tools in one order, passes values on and stops at the first broken step.
