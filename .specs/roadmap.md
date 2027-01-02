# Roadmap

Each task lists its area and needs.

## Milestone 1: Paired run (`.specs/paired-run/`, `.specs/stage-rules/`)
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C1 | Engine | Paired runs, stage rules, local API | |
| X1 | Interface | Check screen, evidence drawer, history, all states | C1 |

## Milestone 1b: Website check (`.specs/site-check/`), first priority
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C15 | Engine | Check any website from its address: pages, links, errors, accessibility, mobile, speed, flows | C1 |
| X7 | Interface | Home screen, start form, live progress, findings, page view, flow editor | contract in `contracts/site.ts` |

## Milestone 2: Investigator (`.specs/investigator/`)
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C2 | Engine | Contract and real examples for investigations | |
| C3 | Engine | Record every database write with its SQL statement | C1 |
| C4 | Engine | Experiments that isolate the smallest failing set of inputs | C1 |
| C5 | Engine | Find the source lines of the statement that wrote the wrong value | C3 |
| C6 | Engine | Verify a fix: baseline, changed, restored, with control cases | C4 |
| C7 | Engine | AI proposes a cause and a fix; works fully without a key | C5, C6 |
| C16 | Engine | Agent team: analyst, two independent fixers, skeptic, reporter. Experiments decide | C7 |
| C17 | Engine | Approved fix: plan, approval, change in the project, test there, rollback, undo, report | C6 |
| C18 | Engine | Health review of a project or a GitHub repository, with file, line, fix and the view of 32 roles | C15 |
| X10 | Interface | Health review screen. Next after X9 | C18 |
| C19 | Engine | Toolbox 1: API requests (Bruno, Ajv), database viewer, Lighthouse, Vitest and pytest in one timeline | C18 |
| C20 | Engine | Toolbox 2: MSW, Prism, WireMock, Schemathesis, k6, DuckDB, Flyway, Prisma Studio, Storybook | C19 |
| C21 | Engine | Toolbox 3: Promptfoo, Ollama, Netron | C19 |
| C22 | Engine | Toolbox 4: Sentry, OpenTelemetry, Loki, Jaeger, Langfuse, Microcks, MLflow, React Developer Tools | C19 |
| X11 | Interface | Toolbox screens and the shared timeline | C19 |
| X9 | Interface | Fix plan, approval, result, undo, report download. First after X2 | C17 |
| X8 | Interface | Agent team view | C16 |
| X2 | Interface | Investigation workspace: ledger, experiment matrix, write timeline | C2 |
| X3 | Interface | Code view, fix editor, diff, three-phase verification | C2 |

## Milestone 3: Recipes (`.specs/recipes/`)
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C8 | Engine | Save, run and prove a recipe; command line and GitHub Actions | C6 |
| X4 | Interface | Recipe library, run view, proof view | C2 |

## Milestone 4: Real projects
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C9 | Engine | `mtool init` drafts a manifest from a repository; the developer confirms each rule | C8 |
| C10 | Engine | A FastAPI and PostgreSQL sample passes the same acceptance | C9 |
| X5 | Interface | Setup flow for the drafted manifest | C9 |

## Milestone 5: Product
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C11 | Engine | One command starts the whole application | C1 |
| C12 | Engine | Affected-record analysis: confirmed, possible, insufficient evidence | C6 |
| C13 | Engine | Benchmark: coding agent alone, with evidence, with experiments | C7 |
| X6 | Interface | Command menu, keyboard map, compare two checks, final accessibility and visual audit | X1 to X4 |
| C14 | Engine | Installable Windows application | C11, X6 |
