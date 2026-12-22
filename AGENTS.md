# Project Agent Guidelines

## Source of Truth (`.specs/`)
Before exploring the codebase or editing any file:
1. Read `.specs/decisions.md` for accepted architecture, library, and security decisions.
2. Read the relevant `.specs/<feature>/` (`requirements.md`, `design.md`, `tasks.md`) for the area you are touching.
3. Read `DESIGN.md` before UI work, and `contracts/` before using or changing the API.
4. Do NOT contradict an `Accepted` ADR in `.specs/decisions.md` or alter a spec contract without explicit user approval.
5. When you make a new architectural or library decision, append a new `ADR-NNN` entry to `.specs/decisions.md`.

## Workflow
Follow `.claude/skills/spec-driven/SKILL.md`. Never skip a user-approval gate.

## Ownership (ADR-012)
- Codex: `ui/` only.
- Claude: everything else, including `contracts/`.
- Do not edit the other owner's files. Request a contract change instead.
- UI work follows `DESIGN.md` and `.specs/workbench-ui/requirements.md`.
