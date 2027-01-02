# Mtool

**Quantity 1 saves correctly. Quantity 2 does not. Where does it break first?**

Mtool answers that question with evidence. It runs the working case twice and the failing case once in a real browser. It then links what the browser, the API and PostgreSQL recorded for the same order, applies a chain of rules, and reports where the wrong value first became visible. Checks and investigations use no AI.

[Try the browser version](https://mtool-majid161.vercel.app). It checks files, public GitHub repositories and web pages. The full browser, API and database trace runs on your own computer.

## What it does

- **Finds the first failure.** Compares a working and a failing request across browser, API and database.
- **Finds the cause.** Names the input that triggers it, the database write and the line of code.
- **Tests a fix before you trust it.** Runs your change in a separate copy: before it, with it, and with it removed again.
- **Applies a fix only after you approve it.** If the retest fails, the original file comes back.
- **Keeps the lesson.** Turns a solved bug into a test that runs again later.
- **Reviews a whole project.** Lists problems with file, line, reason and suggested fix.

## Run it

You need Node.js 22.18 or newer, and Chrome or Edge. You do not need to install PostgreSQL.

```sh
git clone https://github.com/malikmajid161/MTool.git
cd MTool
npm start
```

This one command installs the packages, builds the interface, starts Mtool and opens your browser. Later runs repeat only what has changed. Press `Ctrl+C` to stop.

Mtool runs from a clone, as native TypeScript without a build step. The server listens on `127.0.0.1` only and refuses requests from other computers. `node src/cli.ts --help` lists every command.

### Run it with Docker

```sh
docker compose up --build
```

Open <http://localhost:4317>. The image includes Chromium, and results stay in the `mtool-output` volume. The container can test the included demo shop and other copies inside it. To trace a project on your computer, use `npm start` instead.

Keep the `127.0.0.1` in `compose.yaml`. Mtool can run project code and has no login, so it must not be reachable from a network.

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Starts the full application |
| `npm run acceptance` | Checks four builds. Exit code 0 means every known bug was found in its own place and the fixed build passed |
| `npm run check -- buggy-api` | Checks one build: `buggy`, `buggy-api`, `buggy-screen` or `fixed`. Exit code 1 means a bug was found |
| `npm run check:buggy` | Checks the buggy build. Exit code 1 is the correct result |
| `npm run check:fixed` | Checks the fixed build. Expects exit code 0 |
| `npm run site -- https://your-site.com --i-own-this-site` | Tests your own website: links, errors, accessibility, mobile and speed |
| `npm run investigate -- buggy` | Finds the cause: which input, which database write, which line. Needs no AI |
| `npm run verify -- <investigation> fix.json` | Tests your fix in a separate copy: before, with and without it |
| `npm run team -- <investigation> --allow-runs` | AI agents look for a fix, and the test decides. Needs `GROQ_API_KEY` in `.env` |
| `npm run fix -- <investigation> p1` | Shows the plan for a fix. Type `yes` to change the real file and test again |
| `npm run undo -- <investigation> p1` | Takes a fix out again |
| `npm run recipe -- save <investigation> "Name"` | Turns a bug into a permanent test |
| `npm run recipe -- run fixed` | Runs all saved tests |
| `npm run serve` | Starts the local API for the interface at `http://127.0.0.1:4317` |
| `npm run selftest` | Mtool tests its own interface by using it |
| `npm test` | Runs the unit and server tests |
| `npm run typecheck` | Runs the TypeScript check |

Results are saved in `mtool-output/<check_id>/` as `report.md`, `evidence.json` and screenshots.

Exit codes: `0` is PASS. `1` is VIOLATION. `2` is UNSTABLE, BASELINE_FAILED, INCONCLUSIVE or an error in Mtool itself.

## Review a whole project

```sh
npm run health                                          # Mtool itself, or your project with --project
npm run health -- https://github.com/owner/project      # any public GitHub project
```

Every problem comes with its file and line: what is wrong, why, and what to change. The report also summarises the project from the viewpoint of 32 senior roles. Code from GitHub is only read, not run. Add `--allow-runs` to run its tests too, but only for a project you trust. With `--ai` a model also reads the code, and its view is labelled "opinion".

## Examine any folder

```sh
npm run examine -- "C:\path\to\my-project"                # only reads
npm run examine -- "C:\path\to\my-project" --allow-runs   # also runs tests, services and the page
```

- It works out what is in the folder and chooses the tools that fit.
- When many failures share one cause, it reports one problem.
- It remembers earlier results: a problem is new, fixed or back again.
- It skips files that have not changed and runs one heavy task at a time.
- Everything runs in a copy without `.env`, keys or local databases.
- It does not download very large packages such as `torch` by itself.

## Trace your own project

```sh
npm run init -- "C:\path\to\my-project"
```

Mtool starts your project with a temporary database, fills in the form with values you give, and records what the API answered, what the database stored and what the page showed. You confirm each rule, and it writes `mtool.manifest.json`. After that:

```sh
npm run investigate -- current --project "C:\path\to\my-project"
npm start -- --project "C:\path\to\my-project"
```

Your project needs Node.js, FastAPI or Flask, PostgreSQL, and a form whose API returns the ID of the new row as JSON.

- Mtool does not connect to your real database. If the code contains a fixed database address, it refuses to start the project.
- Secrets in `.env`, such as Stripe and email keys, become `mtool-disabled` during the test. A secret with an unusual name may be missed, so check the settings file.
- If React or Vite runs on its own server, Mtool starts both and connects them.
- Not supported yet: forms behind a login, MySQL, MongoDB, and languages other than Node.js and Python.

## Toolbox: 30 tools in one place

Tools for the browser, API, database, logs and AI. Each one uses the same form and gives the same kind of result: the problem, file and line, reason, and fix.

```sh
npm run tools                                                     # all tools and their state
npm run tool -- axe url=http://localhost:3000                     # run one tool
npm run tool -- lighthouse --install url=http://localhost:3000    # install it on first use
npm run tool -- database query="SELECT * FROM orders" --project "C:\\my\\project"
npm run tool -- check my-check                                    # several tools on one timeline
```

- A tool is installed when you first use it, in Mtool's own folder and not in your project.
- You install k6, Ollama, Java and Python yourself. Mtool tells you what is missing.
- Sentry, Loki, Jaeger, Langfuse, Microcks and MLflow need the address of your server or account. Sentry and Langfuse have not been tested with a real account yet.
- The database tool only reads. Changes made in Prisma Studio are real.
- Passwords and keys are not saved.

## After a fix: which old records are wrong?

```sh
npm run affected -- <investigation> <change> "postgres://..."
```

Mtool runs each old record through the old and the corrected code. The answer is wrong (with evidence), correct, or cannot be decided. Your database is only read.

## Connect other tools through MCP

```sh
npm run mcp
```

Mtool includes an MCP server over stdio, so any MCP client can use its analysis without sending code to an AI. Each tool takes `folder`, the full path of the project, and only reads:

- `mtool_survey` lists languages, layout and services.
- `mtool_context` builds the import graph: what depends on what, unused files, cycles and hubs.
- `mtool_secrets` finds secrets committed in the Git history and masks them.

Anything that changes files, such as a fix or a cleanup, is **not** available through MCP. It stays behind the local API, which requires approval.

## AI gateway: keep data on your machine

Without `GROQ_API_KEY` or `MTOOL_AI_KEY`, reviews make no AI calls. Checks, detectors, repairs and reports run locally.

When you turn AI on, every model call passes through one gateway that you control from `.env`:

- `MTOOL_AI_URL` sets the service. The default is Groq. It can point to an OpenAI-compatible server on your machine (Ollama: `http://127.0.0.1:11434/v1`) or your company's proxy.
- `MTOOL_AI_ALLOWED_HOSTS` is a comma-separated list. The gateway refuses every other host. With `127.0.0.1,my-company-proxy.local`, Groq cannot be contacted even by accident.
- `MTOOL_AI_DRY_RUN=1` logs what would be sent and sends nothing.
- `MTOOL_AI_AUDIT=/path/to/calls.jsonl` writes one line per call with time, host, model, size and token use. It is off by default.
- `MTOOL_AI_LOG_BODIES=1` adds the cleaned messages to that log. It is off by default because the log grows quickly.

Each message is cleaned first: credentials, AWS, GitHub and Stripe keys, JWTs, email addresses and public IP addresses are removed. `tests/ai-gateway.test.ts` checks this with crafted messages.

## Open it like an app on Windows

Double-click `Mtool.cmd`. `npm run shortcut` adds it to the desktop and Start menu, and `npm run shortcut -- --remove` removes it.

## Limits

- A check shows **where a difference became visible**. `investigate` and `verify` establish the cause.
- A fix is applied only with your approval, and the original file returns if the test fails. Mtool does not commit, push or deploy by itself.
- One fix changes one place in one file.
- The AI agents have not been tested with a real model yet.
- The developer writes the correct total in the manifest. If that is wrong, the verdict is wrong too.
- Tested on the demo shop and three small sample projects (Express, React with Express, FastAPI), not yet on large real projects.
- PostgreSQL is created for each check and removed afterwards. A real database is opened only when you pass a connection to `affected` or the database tool, and then only for reading.

## Development

Mtool is built with AI coding agents. [AGENTS.md](AGENTS.md) describes their rules and ownership, and [DESIGN.md](DESIGN.md) covers the interface.

## License

MIT, see [LICENSE](LICENSE). © 2026 Muhammad Majid Ali.
