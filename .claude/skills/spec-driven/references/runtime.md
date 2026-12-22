# Runtime notes

- Read the host agent’s project instructions as well as `AGENTS.md`. When the host does not automatically load `AGENTS.md`, open it explicitly. Keep decisions and specs in the same `.specs/` folder across agents.

- Use the tools your agent provides. When a question tool is unavailable, ask in chat. Wait for an explicit answer at every approval gate. Reuse approval already given for that exact step.
- For research, use public sources or authorized GitHub access. Report anything you could not inspect. Keep private project details out of public searches.
- Treat companion skills as optional. Use the bundled templates and review checklists when working without them. Apply checks relevant to the project's stack.
- If delegation is permitted, give each auditor the same spec and diff. Keep auditors read-only and assign disjoint files to concurrent fixers. If delegation is unavailable, run the roles sequentially and say that one agent performed the review.
- Respect project instructions and permissions. Only commit, push, merge, open a pull request or remove a worktree when authorized. Preserve unrelated changes.
