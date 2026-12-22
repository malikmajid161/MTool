# Spec-Driven Templates

## 1. `AGENTS.md` (Project Root)

```markdown
# Project Agent Guidelines

## Source of Truth (`.specs/` & `DESIGN.md`)
Before exploring the codebase or editing any file:
1. Read `.specs/decisions.md` for accepted architecture, library, and security decisions.
2. Read `DESIGN.md` at the repo root (if present) for visual tokens, typography, spacing, and UI guardrails.
3. Read the relevant `.specs/<feature>/` (`requirements.md`, `design.md`, `tasks.md`) for the area you are touching.
4. Do NOT contradict an `Accepted` ADR in `.specs/decisions.md`, violate `DESIGN.md`, or alter a spec contract without explicit user approval.
5. When you make a new architectural or library decision, append a new `ADR-NNN` entry to `.specs/decisions.md`.
```

---

## 2. `.specs/decisions.md` (ADR Format)

```markdown
# Architecture & Design Decisions

> Record of agreed decisions. Future agents must follow `Accepted` ADRs unless superseded by user approval.

## ADR-001: <Short Decision Title>
- **Status:** Accepted | Proposed | Superseded by ADR-XXX
- **Date:** YYYY-MM-DD
- **Context:** <Problem or requirement forcing a choice>
- **Options Considered:**
  1. **<Option A>** — Pros: ... | Cons: ...
  2. **<Option B>** — Pros: ... | Cons: ...
- **Decision:** <Chosen option and rationale>
- **Consequences:** <What this enables, constrains, or requires>
```

---

## 3. `.specs/<feature>/requirements.md`

### EARS Patterns (use exactly one per criterion)
1. **Ubiquitous:** `THE <System> SHALL <response>`
2. **Event-driven:** `WHEN <trigger>, THE <System> SHALL <response>`
3. **State-driven:** `WHILE <condition>, THE <System> SHALL <response>`
4. **Unwanted event:** `IF <condition>, THEN THE <System> SHALL <response>`
5. **Optional feature:** `WHERE <option>, THE <System> SHALL <response>`
6. **Complex (strict order):** `WHERE <opt> WHILE <state> WHEN/IF <event>, THE <System> SHALL <response>`

### INCOSE Quality Rules
- Active voice, specific system names (defined in Glossary), no pronouns (`it`, `they`).
- Measurable/verifiable criteria; no vague terms (`quickly`, `user-friendly`) or escape clauses (`where possible`).
- Solution-free (describe *what*, not *how*); positive `SHALL` statements.

### Template
```markdown
# Requirements: <Feature Name>

## Introduction
<1-3 sentence summary of what this spec covers and its boundaries>

## Glossary
- **<System_Name>**: <Definition>

## Requirements

### Requirement 1: <Title>
**User Story:** As a <role>, I want <capability>, so that <benefit>.

#### Acceptance Criteria
1.1. WHEN <event>, THE <System_Name> SHALL <measurable response>
1.2. IF <invalid condition>, THEN THE <System_Name> SHALL <error response>
```

---

## 4. `.specs/<feature>/design.md`

````markdown
# Design: <Feature Name>

## Overview
<Summary of technical approach and alignment with .specs/decisions.md>

## Architecture
```mermaid
flowchart LR
  User --> API --> Service --> DB
```

## Components and Interfaces
<Module responsibilities, public signatures, API routes, Zod/type contracts>

## Data Models
<Tables, schemas, relationships, indexes, RLS/auth rules>

## Correctness Properties
<!-- Include ONLY when PBT applies (parsers, serializers, pure business logic, algorithms). Omit for IaC, UI layout, or simple CRUD. -->
- **Property 1: <Title>** — FOR ALL <quantified input>, <invariant>. **Validates: Requirements 1.1**

## Error Handling
<Failure modes, HTTP status codes, retries, logging>

## Testing Strategy
- **Unit tests:** <Edge cases, error conditions>
- **Property-based tests:** <Library + min 100 iterations, or reason why PBT is omitted>
- **Integration tests:** <End-to-end boundary checks>
````

---

## 5. `.specs/<feature>/tasks.md`

```markdown
# Tasks: <Feature Name>

## Tasks

- [ ] 1. Set up structure, types, and contracts
  - Define interfaces/schemas from `design.md`
  - _Requirements: 1.1_

- [ ] 2. Implement <Component A>
  - [ ] 2.1 Write failing tests for <Component A> (Red)
    - _Requirements: 1.1, 1.2_
  - [ ]* 2.2 Write property test for <Component A>
    - **Property 1: <Title>**
    - **Validates: Requirements 1.1**
  - [ ] 2.3 Implement minimal <Component A> to pass tests (Green)
    - _Requirements: 1.1, 1.2_

- [ ] 3. Checkpoint — Verify all tests, types, and lint pass

- [ ] 4. Integration and wiring
  - [ ] 4.1 Wire <Component A> into application routes/UI
    - _Requirements: 1.1_
  - [ ]* 4.2 Write integration test for end-to-end flow
    - _Requirements: 1.1, 1.2_

- [ ] 5. Final Checkpoint — Full test suite + Phase 4 Review
```
