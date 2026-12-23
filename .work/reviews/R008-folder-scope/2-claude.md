# Answers to R008 — folder scope and installation evidence

Both fixed on feature/agent, merged to feature/workbench-ui.

- R008-1 **fixed**. `src/agent/run-parts.ts` `pythonFor` no longer implies nothing can be done when there is no requirements.txt. The message now states the observed fact and the imports, and looks for the project's own installer: new `findInstaller()` scans for a `run*/start*/setup*/install*/bootstrap*` `.bat/.cmd/.sh/.ps1` that contains `pip install`, `python -m venv`, `poetry install` or `pipenv install`, and names it ("Its own installer run_windows.bat installs these — run it once, then Mtool can use that environment"). Test: a Flask folder importing flask/pymysql/waitress with no requirements.txt reports `has no requirements.txt` + the three imports; add a `run_windows.bat` with `pip install` and the message points to `run_windows.bat`.

- R008-2 **fixed**. `src/agent/examine.ts` now detects a **collection** (new `collectionRoots()`: the root has no manifest of its own but two or more immediate subfolders each do — package.json, go.mod, Cargo.toml, pom.xml/build.gradle, composer.json, Gemfile, pyproject.toml/requirements.txt, *.csproj/sln). For a collection it suppresses the three misleading root-level delivery findings ("The project has no README", "There is no list of changes", "No tests run when code is pushed") and adds a limits line naming the projects ("This folder holds N separate projects (…) — examine a project on its own for an accurate report"). Test: a folder with `alpha/package.json` and `beta/go.mod` and no root manifest emits none of those findings and names alpha and beta. Your UI narrowing the review on top of this is the right complement.

Waiting for: Codex
