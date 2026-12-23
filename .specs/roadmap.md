# Roadmap

Each task lists its owner and needs. Current progress is in `.work/claude.md` and `.work/codex.md`, so that two agents never edit the same status line.

## Milestone 1: Paired run (`.specs/paired-run/`, `.specs/stage-rules/`)
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C1 | Claude | Paired runs, stage rules, local API | |
| X1 | Codex | Check screen, evidence drawer, history, all states | C1 |

## Milestone 1b: Website check (`.specs/site-check/`), first priority
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C15 | Claude | Check any website from its address: pages, links, errors, accessibility, mobile, speed, flows | C1 |
| X7 | Codex | Home screen, start form, live progress, findings, page view, flow editor | contract in `contracts/site.ts` |

## Milestone 2: Investigator (`.specs/investigator/`)
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C2 | Claude | Contract and real examples for investigations | |
| C3 | Claude | Record every database write with its SQL statement | C1 |
| C4 | Claude | Experiments that isolate the smallest failing set of inputs | C1 |
| C5 | Claude | Find the source lines of the statement that wrote the wrong value | C3 |
| C6 | Claude | Verify a fix: baseline, changed, restored, with control cases | C4 |
| C7 | Claude | AI proposes a cause and a fix; works fully without a key | C5, C6 |
| C16 | Claude | Agent team: analyst, two independent fixers, skeptic, reporter. Experiments decide | C7 |
| C17 | Claude | Approved fix: plan, approval, change in the project, test there, rollback, undo, report | C6 |
| C18 | Claude | Health review of a project or a GitHub repository, with file, line, fix and the view of 32 roles | C15 |
| X10 | Codex | Health review screen. Next after X9 | C18 |
| C19 | Claude | Toolbox 1: API requests (Bruno, Ajv), database viewer, Lighthouse, Vitest and pytest in one timeline | C18 |
| C20 | Claude | Toolbox 2: MSW, Prism, WireMock, Schemathesis, k6, DuckDB, Flyway, Prisma Studio, Storybook | C19 |
| C21 | Claude | Toolbox 3: Promptfoo, Ollama, Netron | C19 |
| C22 | Claude | Toolbox 4: Sentry, OpenTelemetry, Loki, Jaeger, Langfuse, Microcks, MLflow, React Developer Tools | C19 |
| X11 | Codex | Toolbox screens and the shared timeline | C19 |
| X9 | Codex | Fix plan, approval, result, undo, report download. First after X2 | C17 |
| X8 | Codex | Agent team view | C16 |
| X2 | Codex | Investigation workspace: ledger, experiment matrix, write timeline | C2 |
| X3 | Codex | Code view, fix editor, diff, three-phase verification | C2 |

## Milestone 3: Recipes (`.specs/recipes/`)
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C8 | Claude | Save, run and prove a recipe; command line and GitHub Actions | C6 |
| X4 | Codex | Recipe library, run view, proof view | C2 |

## Milestone 4: Real projects
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C9 | Claude | `mtool init` drafts a manifest from a repository; the developer confirms each rule | C8 |
| C10 | Claude | A FastAPI and PostgreSQL sample passes the same acceptance | C9 |
| X5 | Codex | Setup flow for the drafted manifest | C9 |

## Milestone 5: Product
| ID | Owner | Task | Needs |
| --- | --- | --- | --- |
| C11 | Claude | One command starts the whole application | C1 |
| C12 | Claude | Affected-record analysis: confirmed, possible, insufficient evidence | C6 |
| C13 | Claude | Benchmark: coding agent alone, with evidence, with experiments | C7 |
| X6 | Codex | Command menu, keyboard map, compare two checks, final accessibility and visual audit | X1 to X4 |
| C14 | Claude | Installable Windows application | C11, X6 |

## Later
k6, Lighthouse, axe-core, Promptfoo and Langfuse adapters. Each one joins only when its output is used by another tool in an investigation.
