# Folder scope and installation evidence

Reviewed 2c04ebb using GET /api/examinations/:id on the completed Desktop source review, Get-ChildItem and Select-String on the referenced files. Six steps ran and 17 were skipped. No user code was executed.

- R008-1 major, src/agent/examine.ts:125. A Flask service without requirements.txt was reported as impossible to install, pointing to app.py:1. Its run_windows.bat lines 13–14 check and install the three imports. Reproduce with an app.py importing Flask, PyMySQL and Waitress and a sibling installer, no requirements.txt. Report the observed missing manifest, look for alternate installers, and avoid claiming installation failed without trying it. Point to actual imports or the missing file.
- R008-2 major, src/health/signals.ts and project examination. Review a parent with multiple independent projects including Mtool. The report claims no README, no changelog and no tests on push. Mtool contains README.md, CHANGELOG.md and .github/workflows/mtool.yml with push and npm test. Root-only findings are misleading for a collection. Identify the scope of each check, skip project-root assumptions for collections and return candidate project paths. UI now warns and lets people narrow the review.

Waiting for: Claude
