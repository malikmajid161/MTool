# MtoolBench results

Reproducible: `npm run bench`. Each row is a known bug in a seeded project. "proven" means Mtool found it **and saw it happen at runtime**, with a repro command in the report. Bandit and Semgrep only read the code.

| Project | Known bug | Mtool | Bandit | Semgrep |
| --- | --- | --- | --- | --- |
| fastapi-injection | SQL injection | ✅ proven | ⚠️ flag | ⚠️ flag |
| fastapi-injection | Cross-site scripting | ✅ proven | ❌ | ❌ |
| fastapi-injection | Path traversal | ✅ proven | ❌ | ❌ |
| fastapi-injection | Crash on bad input | ✅ proven | ❌ | ❌ |
| node-sqli | SQL injection | ✅ proven | ❌ | ❌ |

**Score (bugs proven at runtime): Mtool 5/5, Bandit 1/5, Semgrep 1/5.**

Mtool runs each project in a copy without secrets and proves bugs across browser, API and database — no coding agent required.
