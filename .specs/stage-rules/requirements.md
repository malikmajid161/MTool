# Requirements: Stage Rules

Status: built after the user said "continue" on 2026-12-23; written review by the user is still open

## Introduction
The first increment had one rule between the API and the database, so every violation was reported at the database. This spec adds a chain of rules, so the Report can name the API, the database or the browser.

## Glossary
- **Stage_Rule**: One comparison in the chain. The right side names the stage that is judged.
- **Expected_Value**: A correct value written in the Manifest for one case.
- Other terms are defined in `.specs/paired-run/requirements.md`.

## Requirements

### Requirement 1: Name the first broken stage
**User Story:** As a developer, I want to know which stage is wrong first, so that I do not inspect a correct database.

#### Acceptance Criteria
1.1. THE Runner SHALL apply every Stage_Rule to every Run, in Manifest order.
1.2. WHEN a Stage_Rule breaks in the Failing_Case, THE Report SHALL name the stage of the first broken Stage_Rule.
1.3. WHEN a violation exists, THE Report SHALL show both compared values and the source of each value.
1.4. IF evidence is missing before the first broken Stage_Rule, THEN THE Report SHALL give the verdict INCONCLUSIVE.
1.5. IF evidence is missing after the first broken Stage_Rule, THEN THE Report SHALL keep the violation.
1.6. IF a Stage_Rule uses an Expected_Value that a case lacks, THEN THE Runner SHALL stop before starting the Demo_Shop and name the field.

### Requirement 2: Proof for each stage
#### Acceptance Criteria
2.1. WHEN the acceptance command runs, THE Runner SHALL report the bug in `buggy` at the database, in `buggy-api` at the API and in `buggy-screen` at the browser.
2.2. WHEN the acceptance command runs, THE Runner SHALL report `fixed` as PASS with the same Manifest.

## Limit
The developer writes the Expected_Value. A wrong Expected_Value gives a wrong verdict.
