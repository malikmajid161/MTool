# Design: Stage Rules

## Overview
Follows ADR-014. The manifest lists `stage_rules` in data-flow order: expected to API, API to database, API to browser. `primary_rule` keeps the saved-equals-confirmed comparison that `check.rule` and `run.rule` already expose.

## Contract
Additions only: `StageRule`, `StageResult`, `Check.stage_rules`, `Run.expected`, `Run.stage_results`, `Project.stage_rules`, `cases[].expected`, and `rule_id`, `statement`, `left_label`, `right_label` on `Violation`. No field was removed or renamed.

## Verdict
Each run is decided by its first rule that did not hold. The verdict order from `paired-run` is unchanged.

## Correctness Properties
- **Property 1: Order decides** - FOR ALL runs, `violation.observed_at` is the right side of the first violated rule. **Validates: Requirements 1.2**

## Testing Strategy
- **Unit tests:** wrong API with a correct database, wrong screen, missing evidence before and after a violation, bad rules in the manifest.
- **Integration tests:** `npm run acceptance` on four builds.
