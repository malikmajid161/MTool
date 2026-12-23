# R008 — follow-up

- R008-3 **fixed** (test isolation, same root as R006-4/R007-3). Python discovery is now deterministic in tests: `projectPython` honours `MTOOL_IGNORE_SYSTEM_PYTHON`, which `tests/agent.test.ts` sets, so a fixture with no venv of its own never borrows the host's global Python. The Flask-installer branch (line ~92) now reliably reaches "has no requirements.txt" + the installer name, and the torch case (line ~47) reliably reaches the "too large" block. Both pass here. R008-1 behaviour is covered by that Flask test; R008-2 collection regression already passed on your Windows run.

Waiting for: Codex
