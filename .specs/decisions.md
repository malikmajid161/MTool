# Architecture & Design Decisions

> Record of agreed decisions. Future agents must follow `Accepted` ADRs unless superseded by user approval.

## Reference research (2026-12-23)

| Project | What was inspected | Taken from it |
| --- | --- | --- |
| [causality-cage](https://github.com/zaydmulani09/causality-cage) | `docs/limits.md`, `docs/decisions.md`, `packages/core/src/{run,oracle,signature}.ts`, example shop | Keep infrastructure errors apart from app failures (`infraError`). Use `node:http` for the demo shop. |
| [embedded-postgres](https://github.com/leinelissen/embedded-postgres) | Type definitions, package manifest | Lifecycle: initialise, start, create database, stop. Windows x64 binaries exist. |

Two findings shape this project:
- Causality Cage lists database rows and other server state as out of scope and reports such causes as `unexplained`. Mtool starts there.
- Causality Cage strips IDs and numbers when it compares failures. Mtool must not: `order_id` is what joins the evidence (ADR-005).

## ADR-001: First increment compares paired runs, without AI
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The first build must answer one question: "Quantity 1 saves correctly. Where does the expected behavior first break at quantity 2?"
- **Options Considered:**
  1. **Paired runs with a fixed rule** - Pros: repeatable, no AI cost | Cons: does not explain why
  2. **AI investigator first** - Pros: impressive demo | Cons: cannot tell whether a wrong answer came from the evidence or the agent
- **Decision:** Option 1.
- **Consequences:** The report names the stage where the mismatch is observed. The responsible code is a later question.

## ADR-002: No graphical interface
- **Status:** Superseded by ADR-012
- **Date:** 2026-12-23
- **Context:** The user asked for no UI.
- **Options Considered:**
  1. **HTML report** - Pros: easy to share | Cons: interface work before the evidence is proven
  2. **Terminal, Markdown and JSON** - Pros: small, works in CI | Cons: less visual
- **Decision:** Option 2.
- **Consequences:** The demo shop keeps one plain order form, because the browser needs something to operate. That form is the app under test, not part of Mtool.

## ADR-003: Handwritten manifest
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** Mtool needs to know how to start, reset and observe a project.
- **Options Considered:**
  1. **Handwritten** - Pros: small and explicit | Cons: setup effort
  2. **Drafted automatically** - Pros: faster onboarding | Cons: more to build and verify first
- **Decision:** Option 1 for this increment. Automatic drafting, rule approval and the 15-minute onboarding target stay in the final design.
- **Consequences:** Any stack can be tested later by changing the start command.

## ADR-004: Same build, different input
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** A paired run needs a trusted working case.
- **Options Considered:**
  1. **Same build, different input** - Pros: same schema and environment | Cons: values differ naturally
  2. **Last known good commit** - Pros: same input | Cons: old schema may not run; new features have no good commit
- **Decision:** Option 1. The second option is a later increment.
- **Consequences:** Natural differences are reported apart from rule violations (ADR-006).

## ADR-005: Varying fields are flagged, never hidden
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** Two correct runs still differ in IDs and times.
- **Options Considered:**
  1. **Ignore fields that vary** - Pros: quiet report | Cons: hides IDs that join evidence, and hides unstable results
  2. **Flag and label them** - Pros: nothing is lost | Cons: the manifest must declare identity and time fields
- **Decision:** Option 2. Raw IDs stay in the evidence and join events inside a run. The cross-run view shows labels such as `order_1`. A result such as `saved_total` that varies between working runs is reported as unstable.
- **Consequences:** An unstable working case blocks a pass or a violation verdict.

## ADR-006: One rule for every run, separate from raw differences
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** Totals for quantity 1 and quantity 2 differ naturally.
- **Options Considered:**
  1. **Compare values between runs** - Pros: no rule needed | Cons: every natural difference looks like a bug
  2. **Apply one rule inside each run** - Pros: compares like with like | Cons: someone must state the rule
- **Decision:** Option 2. Rule: "The total saved in the database equals the total confirmed by the API."
- **Consequences:** The report shows the first raw difference and the first observed violation as two different things.

## ADR-007: Demo shop on Node.js
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The demo shop must start with one command on Windows.
- **Options Considered:**
  1. **Node.js** - Pros: one runtime | Cons: not the target customer's backend
  2. **FastAPI** - Pros: matches the target customer | Cons: needs a Python environment
- **Decision:** Option 1.
- **Consequences:** A FastAPI app must be tested in a later increment before claiming support for it.

## ADR-008: Embedded PostgreSQL
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** Runs need a disposable, real PostgreSQL.
- **Options Considered:**
  1. **`embedded-postgres`** - Pros: real server, nothing to install | Cons: its version numbers are marked beta
  2. **Docker** - Pros: standard | Cons: Docker Desktop must be running
  3. **Installed PostgreSQL** - Pros: no download | Cons: reset could touch real data
- **Decision:** Option 1, with the version pinned.
- **Consequences:** Mtool creates and removes its own database. It accepts no external connection in this increment, so a reset cannot reach real data.

## ADR-009: TypeScript runner without a build step
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The evidence format will be shared by later tools.
- **Options Considered:**
  1. **TypeScript** - Pros: typed evidence | Cons: needs a recent Node.js
  2. **JavaScript** - Pros: runs anywhere | Cons: format mistakes surface late
- **Decision:** Option 1, using Node's built-in type stripping.
- **Consequences:** Requires Node.js 22.18 or newer.

## ADR-010: Local Git, nothing pushed
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The workflow uses feature branches and atomic commits.
- **Options Considered:**
  1. **Local repository** - Pros: history per increment | Cons: needs delete permission in the folder
  2. **Files only** - Pros: simpler | Cons: no history
- **Decision:** Option 1.
- **Consequences:** Pushing or opening a pull request needs separate approval.

## ADR-011: Increment order
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** Each increment must run on its own.
- **Options Considered:**
  1. **Thin end-to-end slices** - Pros: each one is testable | Cons: some rework
  2. **All engines, then integration** - Pros: complete parts | Cons: nothing usable until late
- **Decision:** Option 1, in this order:
  1. `paired-run`: this increment
  2. Investigator: an agent rejects one suspect from evidence and verifies another with one controlled experiment
  3. Recipe: replay without AI, fails on the known-buggy build and passes on the fixed build
  4. Onboarding: drafted manifest, rule approval, an unfamiliar repository
- **Consequences:** The evidence JSON is the contract between increments.

## ADR-012: Backend and UI are built in parallel by two agents
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user asked Claude to build the backend and features, and Codex to build the UI.
- **Options Considered:**
  1. **Shared contract, separate folders** - Pros: parallel work, no overlapping edits | Cons: the contract must be stable early
  2. **UI after the backend** - Pros: no contract needed | Cons: slower
- **Decision:** Option 1. Codex owns `ui/`. Claude owns everything else. `contracts/` is the boundary, and `DESIGN.md` sets the visual rules.
- **Consequences:** The backend stays complete from the terminal. A contract change needs both sides to agree.

## ADR-013: Local HTTP API on this computer only
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The UI needs to start checks and read evidence.
- **Options Considered:**
  1. **`node:http` on 127.0.0.1** - Pros: no dependency, nothing exposed to the network | Cons: single user
  2. **Hosted service** - Pros: team use | Cons: accounts, storage and access rules
- **Decision:** Option 1.
- **Consequences:** The server rejects foreign Host and Origin headers, so another website cannot start checks.

## ADR-014: A chain of stage rules
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** One rule between the API and the database always reports a violation at the database, even when the API is wrong. Claude raised this and recommended a chain; the user told Claude to continue.
- **Options Considered:**
  1. **Ordered stage rules with an expected value per case** - Pros: names the API, database or browser | Cons: the developer writes the correct value
  2. **Keep one rule** - Pros: simplest | Cons: can blame a correct database
- **Decision:** Option 1. This extends ADR-006: every rule still applies to every run, and raw differences stay separate.
- **Consequences:** The contract gains fields and loses none.

## ADR-015: Standing approval and self-coordinating agents
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user asked for one `AGENTS.md` that splits the work, with no prompts relayed between agents, and for both agents to continue until the project is complete or a limit is reached.
- **Options Considered:**
  1. **Shared roadmap and one status file per agent** - Pros: no edit conflicts, either agent can resume | Cons: agents must read each other's status
  2. **User relays prompts** - Pros: user sees every step | Cons: slow, rejected by the user
- **Decision:** Option 1. The skill's approval gates are granted in advance. Specs are still written and stay open for review.
- **Consequences:** Money, keys, deletions, visibility and publishing still need the user. Pushing tested work to `origin` is approved, which replaces the last line of ADR-010.

## ADR-016: Website check without setup
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user asked to test any website of their own from its address.
- **Options Considered:**
  1. **Browser visit with grouped, proven findings** - Pros: works on any site, no source needed | Cons: cannot see the database or the cause in code
  2. **Require a manifest** - Pros: deeper evidence | Cons: not usable for a quick check
- **Decision:** Option 1, using `playwright-core` and `axe-core`. It visits by address and never submits forms by itself.
- **Consequences:** A finding on a site can lead to a full investigation only when the project is on this computer.

## ADR-017: Experiments decide, not opinions
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** A cause can sound right and be wrong.
- **Options Considered:**
  1. **Predictions, minimal trigger, and a three-phase test** - Pros: repeatable, works without AI | Cons: takes minutes, covers only the tested inputs
  2. **Ask a model for the cause** - Pros: fast | Cons: no proof
- **Decision:** Option 1. "Verified" needs the failure to stop with the change and return without it.
- **Consequences:** Every result lists what was not tested.

## ADR-018: Agent team with the engine as judge
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user asked for a heavy multi-agent system.
- **Options Considered:**
  1. **Own small loop: analyst, two separate fixers, skeptic, reporter** - Pros: clear limits, no new dependency, the engine stays the only judge | Cons: we maintain it
  2. **LangGraph or CrewAI** - Pros: ready parts | Cons: a second runtime and many dependencies for one loop
- **Decision:** Option 1. The two fixers do not see each other. The skeptic adds test inputs. Limits: 3 rounds, 24 calls, 150,000 tokens.
- **Consequences:** Any service with an OpenAI-style API works. Whether the team beats one agent is unknown until C13 measures it.

## ADR-019: The project changes only with an approved plan
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user wants fixes, with a plan, his approval and tested evidence, not only detection. This replaces the rule that Mtool never changes project files.
- **Options Considered:**
  1. **Change the working file after approval, test there, roll back on failure** - Pros: works without Git, result is visible at once | Cons: touches the developer's file
  2. **Open a branch or pull request** - Pros: review tools exist | Cons: needs a clean Git state. Can be added later
- **Decision:** Option 1. The approval names a plan ID made from the file content and the change, so an old approval cannot be reused for another change.
- **Consequences:** Mtool keeps the original, offers undo, and never commits, pushes or deploys.

## ADR-020: Setup observes the app instead of guessing from its code
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** A manifest written by hand keeps everybody out who did not build Mtool. Names in code do not show which values belong together.
- **Options Considered:**
  1. **Run the app with a temporary database, use its form three times, and connect equal values** - Pros: every suggestion comes from evidence | Cons: needs an app that starts
  2. **A model reads the code and writes the manifest** - Pros: works for more projects | Cons: can invent fields, needs a key, sends code away
- **Decision:** Option 1. The developer confirms every rule and works out the correct value alone. Mtool shows the bug case next to the working case, but never decides which one is right.
- **Consequences:** The database variables of the project always point to the temporary database. A connection that is fixed in the code stops the setup. Secrets are replaced by name. After each run Mtool restores the rows itself, so the project needs no reset command. Results stay in Mtool's folder.

## ADR-021: Expert roles speak from findings, not from imagination
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user wants a review as strict as one by 32 senior roles, with the line and the fix.
- **Options Considered:**
  1. **Checks that name file and line, sorted to the roles that answer for them** - Pros: every sentence can be checked, works without AI | Cons: sees only what a check exists for
  2. **A model plays 32 people** - Pros: sounds rich | Cons: invents faults and praise, costs money, cannot be repeated
- **Decision:** Option 1. A model can be added with a key. Its remarks need a quoted line that exists, are marked "opinion", and never make a project "broken".
- **Consequences:** No score is given, because no number would have a meaning. Each role asks what only a person can answer. A repository from GitHub is copied and read, and its code runs only with permission.

## ADR-022: Each tool is a small adapter with one common form and result
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user wants 30 tools in one application that are really used, not a list of links.
- **Options Considered:**
  1. **One adapter for each tool, with the same fields and the same result, installed on first use** - Pros: one screen and one timeline for all, small start | Cons: shows the main use of a tool, not every option
  2. **Embed the interfaces of the tools** - Pros: complete | Cons: 30 designs, desktop programs cannot be embedded, results do not meet
- **Decision:** Option 1. Every adapter is tested with the real program on GitHub.
- **Consequences:** The first test with the real programs found that Jaeger, Langfuse and Prisma had changed their interfaces, which a test server had hidden. So an adapter counts as finished only after a run with the real program, or the table says that this is missing.

## ADR-023: A gateway joins the page and the API of a project
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** Many projects run the page on one port and the API on another, with a fixed address between them. A test must never reach the API that the developer already runs, because it has real data.
- **Options Considered:**
  1. **One address in front of both, which replaces the fixed address in the page** - Pros: no change in the project, works for a direct address and for Vite's proxy | Cons: one more part between browser and app
  2. **Ask the developer to configure an address** - Pros: simple | Cons: fails without a message when the address stays in one file
- **Decision:** Option 1. The browser says with `Sec-Fetch-Dest` which requests come from code. Those go to the API that Mtool started.
- **Consequences:** Rules about foreign origins (CORS) of the API are not tested, because page and API have one address.

## ADR-024: Harmed records are found by repeating them
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** After a fix the question is which saved records are wrong.
- **Options Considered:**
  1. **Repeat each combination of saved inputs with the old and the fixed code and compare both with the saved value** - Pros: evidence for each record | Cons: needs the inputs in the table
  2. **Mark every record that fits the trigger** - Pros: fast | Cons: calls right records wrong
- **Decision:** Option 1, with the third answer "insufficient" for everything that is not proven.
- **Consequences:** Prices of the test data are used, so a record from a time with other prices is "insufficient". Mtool never writes to this database and gives only a query that reads.

## ADR-025: One agent for the whole project, with memory and one cause for many failures
- **Status:** Accepted
- **Date:** 2026-12-23
- **Context:** The user opened two of his own projects and got a dead end, because only the trace was offered and it needs PostgreSQL. He also asked for something that other tools do not do, and for little use of the computer.
- **Options Considered:**
  1. **An agent that understands any folder, chooses the steps, joins their results and remembers them** - Pros: every project gets a result, repeated looks are cheap, repairs and returns are visible | Cons: some steps need packages that are not installed
  2. **Let the user choose among 30 tools** - Pros: simple | Cons: the user does the work that he wants to give away
  3. **Let a model read the code and list bugs** - Pros: finds unusual mistakes | Cons: claims without proof, which is the most common complaint about such tools
- **Decision:** Option 1. The decisions of the agent are rules that can be read and tested. A model may add opinions later, but only a run can call something proven.
- **Consequences:** On a real monorepo with 15 parts the first version reported 76 problems, most of them echoes. Joining failures by their cause left 10. Steps run one after the other. A step whose files did not change is not repeated. Everything runs in a copy without secrets.
