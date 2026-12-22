---
name: spec-driven
description: >-
  Spec-driven software engineering workflow with persistent decisions (.specs/decisions.md),
  GitHub reference research, Agile vertical-slice specs (.specs/feature/{requirements,design,tasks}.md),
  auto-scaffolded AGENTS.md, TDD execution with Ponytail coding discipline, efficient Git/GitHub
  branching, and a two-batch audit-then-fix review pipeline.
---

Read the [runtime notes](./references/runtime.md) before following this workflow.


# Spec-Driven Development Workflow

Follow these five gated phases in order. Never skip a user-approval gate.

## Phase 0: Bootstrap Workspace

1. Read `AGENTS.md` and check for an existing decision log and feature specs. If the project already defines their locations, use those paths throughout this workflow and adapt the templates accordingly. If locations conflict, ask before creating or moving files.
2. For new projects, create `.specs/decisions.md` from [templates.md](./references/templates.md) and store each feature in `.specs/<feature>/`. Create `AGENTS.md` if missing, or append the template’s Source of Truth section only if equivalent guidance is absent. Preserve existing content.
3. If the project includes UI and `DESIGN.md` does not exist at the repo root, use `design-md` if available or agree on design tokens and layout rules with the user and record them in `DESIGN.md` before designing or building UI specs.

## Phase 1: Discovery, GitHub Research & Decisions (`.specs/decisions.md`)

1. Interview the user in chat (use the agent’s question tool for discrete choices, concise questions for open-ended scope) covering:
   - Core goal, target users, and non-goals
   - Constraints (timeline, hosting, existing stack, security/compliance)
2. **GitHub & Web Reference Research:**
   - Use available GitHub tools or `gh`/public GitHub APIs and the available web search/open tools to find 1–3 similar open-source projects.
   - Inspect their actual directory structure, config, and key implementation files (not just READMEs) to see how they solve routing, state, auth, or data modeling.
   - Summarize relevant patterns and pitfalls for the user.
3. For every critical architectural, library, database, auth, or UI choice:
   - Present 2–3 concrete options with **Tradeoffs** and a **Recommendation** informed by the research above.
   - Wait for the user to decide in chat.
4. Record each accepted choice in `.specs/decisions.md` as an `ADR-NNN` entry (see [templates.md](./references/templates.md)).
5. **Gate:** Confirm `.specs/decisions.md` with the user before decomposing into specs.

## Phase 2: Agile Vertical-Slice Decomposition & Per-Spec Docs

1. **Split into Vertical Slices (DDD Bounded Contexts + Walking Skeleton):**
   - Divide the system into cohesive, end-to-end testable specs under `.specs/<kebab-case-feature>/` (each spec owns its data, logic, and interface).
   - Order specs as **Agile increments**: Spec 1 is a thin "walking skeleton" the user can run and test immediately; subsequent specs add independent vertical slices.
   - Define shared interfaces/contracts between specs and get user approval on the split.
2. For the current increment's spec, generate three documents with a stop gate after each:
   - **`requirements.md`**: **EARS** (6 patterns) + **INCOSE** quality rules + `Glossary`. **Stop for user review.**
   - **`design.md`**: Inspect the repo + GitHub references. Include `Overview`, `Architecture` (C4 Mermaid), `Components and Interfaces` (contracts/schemas), `Data Models`, `Correctness Properties` (only when PBT applies), `Error Handling`, and `Testing Strategy`. **Stop for user review.**
   - **`tasks.md`**: Ask target language if design used pseudocode. Emit an incremental checklist citing `_Requirements: X.Y_`, optional `*` test tasks, and `Checkpoint` tasks. **Stop and ask for explicit consent before implementing.**

## Phase 3: Agile TDD Work Phase (After User Consent)

Build one spec increment at a time (or parallel independent specs via subagents when available with disjoint git worktrees) so the user can see and test working software after each increment:

1. **Git Setup:** Create a feature branch (`feature/<spec>`) or `git worktree` for isolated work. Keep commits **meaningful and atomic** (one logical unit per conventional commit—avoid noisy per-file micro-commits).
2. **Coding Discipline (`ponytail`):** Use `ponytail` if installed. In all cases apply these rules—smallest complete change, reuse repo helpers/stdlib/installed deps, no speculative abstractions, keep validation at trust boundaries, security, and accessibility intact.
3. **Sub-Phase A — Red (Create Tests):** Write unit, property-based (if applicable), and integration tests from `requirements.md` and `design.md`. Run tests and verify they fail initially.
4. **Sub-Phase B — Green (Implement Code):** Write minimal code to pass tests, check off `[x]` in `tasks.md`, commit meaningful units, and append any new architectural decisions to `.specs/decisions.md`.
5. **Sub-Phase C — Refactor:** Present 5 options using the question tool or chat: (1) Performance Optimization, (2) Code Structure, (3) Design Patterns, (4) Security Hardening, (5) Keep As-Is. Apply the chosen option while keeping tests green.
6. **Increment Demo Gate:** Present how to run/test this working increment to the user before moving to the next spec or merging.

## Phase 4: Two-Batch Audit & Fix Review

After an increment passes tests, run two sequential batches using [review-and-ui.md](./references/review-and-ui.md):

1. **Batch 1 — Parallel Auditors (subagents when available):**
   - **API Security Auditor** (`roadmap.sh/api-security-best-practices`)
   - **Backend Performance Auditor** (`roadmap.sh/backend-performance-best-practices`)
   - **Frontend Performance Auditor** (`roadmap.sh/frontend-performance-best-practices`) *(if frontend exists)*
   - **Code Review & Simplicity Auditor** (`roadmap.sh/code-review-best-practices` + `ponytail`)
   - **UI/UX & Accessibility Auditor** *(if spec has UI; WCAG 2.1 AA + `emil-design-eng` + `react-best-practices`)*
2. **Batch 2 — Fixer Batch:**
   - Consolidate Batch 1 findings by severity (`Critical` / `High` / `Medium`). Confirm any architectural/breaking fix with the user.
   - Dispatch a fixer subagent (or parallel fixers on disjoint files) to resolve the reported issues, re-run tests/typecheck/lint, and verify fixes.
3. **Git Wrap-up:** Make a clean review-fix commit, merge `feature/<spec>` cleanly (or open a PR via available GitHub tools or `gh` if remote exists), and clean up temporary worktrees.
