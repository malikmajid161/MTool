# Changes

## Not released

- Docker image and `docker compose up`, tested with the acceptance check
- README in English
- Project agent: `npm run examine -- <folder>` looks at any project, chooses the steps, joins failures with one cause, and remembers what is new, fixed or back
- A folder with several projects lists them with a reason for each
- Projects with a React page and an API as two servers, and FastAPI and Flask projects
- Setup and project switch through the interface's API
- After a tested fix: which saved records did the bug harm? The database is only read
- `Mtool.cmd` and `npm run shortcut` open Mtool like an application on Windows
- Fixed: a repository from GitHub that was allowed to run could read the `.env` values of your own project
- Toolbox: 30 tools for browser, API, database, logs and AI with one form, one result and one timeline
- Project checks: steps of different tools that pass values on, saved in the project
- Automatic checks belong to one project folder and continue when the page is closed
- Health review of a project or a GitHub repository, with file, line and fix for each finding, and the view of 32 roles
- Setup for ordinary Node.js and PostgreSQL projects
- Website check with your own steps
- Cause finder, tested fixes with approval, undo and report
- AI team, optional
- Saved tests that run on GitHub
