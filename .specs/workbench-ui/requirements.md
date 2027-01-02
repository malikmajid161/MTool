# Requirements: Workbench UI

Area: interface. The backend belongs to the engine.

## Introduction
This spec covers the local web interface for paired-run checks. It reads the API in `contracts/api.md`. Running checks, judging rules and storing evidence belong to the backend.

## Glossary
- **Workbench**: The web interface in `ui/`.
- **Backend**: The Mtool local API.
- **Comparison_Sheet**: The view with three Runs as rows and Browser, API and Database as columns.
- **Evidence_Drawer**: The side panel with raw evidence for one Run and one stage.
- **Joint**: The connector defined in `DESIGN.md` section 1.

## Boundaries
- Files: `ui/` only. Everything outside `ui/` is read-only for the Workbench owner.
- Stack: React, TypeScript in strict mode, Vite, plain CSS with custom properties for the tokens. No component library.
- Types come from `contracts/evidence.ts` by import. A contract change is requested, not made.
- Development data comes from `contracts/examples/*.json`. Real API calls replace it before the increment is done.

## Requirements

### Requirement 1: See the answer first
**User Story:** As a developer, I want the verdict and its proof on the first screen, so that I know where to look without opening logs.

#### Acceptance Criteria
1.1. WHEN a finished check opens, THE Workbench SHALL show the verdict and the Rule statement above the Comparison_Sheet, with `violation.message` when a violation exists and the `summary` text otherwise. The same sentence SHALL NOT appear twice.
1.2. WHEN a violation exists, THE Workbench SHALL show `violation.left` and `violation.right` at 32px, named by `violation.left_label` and `violation.right_label`, with the broken Joint between the two values.
1.3. WHEN a violation exists, THE Workbench SHALL show the `violation.limit` text next to the verdict.
1.4. THE Workbench SHALL show 1.1 to 1.3 without scrolling in a 1280 by 720 window.

### Requirement 2: Compare the runs
**User Story:** As a developer, I want the three runs side by side, so that I can see what changed.

#### Acceptance Criteria
2.1. THE Comparison_Sheet SHALL show the working runs first, the failing case last, and the inputs of each Run.
2.2. THE Comparison_Sheet SHALL show each Run's browser outcome, compared values and Joint.
2.2a. THE Comparison_Sheet SHALL mark the stage in `violation.observed_at` as the first broken stage, and SHALL show every entry of `stage_results` for the selected Run in the given order.
2.3. WHERE a field has `varies_between_working_runs`, THE Workbench SHALL show the field with the word "varies", except when its `kind` is `identity`.
2.4. THE Workbench SHALL show `first_raw_difference` separately from the violation, with the text "Expected to differ: the inputs are different".
2.5. THE Workbench SHALL show identity labels such as `order_1` in the Comparison_Sheet and the raw ID in the Evidence_Drawer.

### Requirement 3: Open the evidence
**User Story:** As a developer, I want the raw evidence behind any value, so that I can check the claim myself.

#### Acceptance Criteria
3.1. WHEN the developer selects a stage cell, THE Workbench SHALL open the Evidence_Drawer for that Run and stage.
3.2. THE Evidence_Drawer SHALL show, by stage: the screenshot and outcome; the method, path, status, request and response; or the SQL, parameters and every reading.
3.3. THE Evidence_Drawer SHALL show the basis of each link, such as "order_id matches exactly".
3.4. WHEN `changed_after_first_reading` is true, THE Evidence_Drawer SHALL mark the values that changed between readings.
3.5. THE Evidence_Drawer SHALL offer a copy action for the SQL, the response and the raw ID.
3.6. THE Evidence_Drawer SHALL show the related backend log lines, or the text "No log line contains this order ID".

### Requirement 4: Run a check
**User Story:** As a developer, I want to start a check and see progress, so that I know the tool is working.

#### Acceptance Criteria
4.1. WHEN the developer selects a build and starts a check, THE Workbench SHALL open that check and show each progress step in order.
4.2. WHILE a check runs, THE Workbench SHALL disable the start action and name the running step.
4.3. IF the Backend answers `409`, THEN THE Workbench SHALL link to the running check.
4.4. IF the Backend cannot be reached, THEN THE Workbench SHALL show the command `npm run serve` and a retry action.
4.5. IF a check has the status `error`, THEN THE Workbench SHALL show the `error` text and no verdict.

### Requirement 5: Return to earlier checks
**User Story:** As a developer, I want past checks listed, so that I can compare the buggy and fixed builds.

#### Acceptance Criteria
5.1. THE Workbench SHALL list checks newest first with build, verdict, summary and time.
5.2. WHEN a check is open, THE Workbench SHALL keep the check ID in the URL, so that reload shows the same check.
5.3. WHEN no check exists, THE Workbench SHALL show one sentence about what a check does and the start action.

### Requirement 6: Usable by everyone
#### Acceptance Criteria
6.1. THE Workbench SHALL support every action by keyboard, with a visible 2px focus ring in `accent`.
6.2. WHEN the Evidence_Drawer opens, THE Workbench SHALL move focus into the drawer; Escape SHALL close the drawer and return focus to the selected cell.
6.3. THE Workbench SHALL announce progress and the verdict through a polite live region.
6.4. THE Workbench SHALL work from 360px to 1920px wide without horizontal page scroll. Below 720px, each Run stacks its stages vertically and the Joint turns vertical.
6.5. THE Workbench SHALL render backend strings as text, never as HTML.

## Done when
- Every verdict, plus running, error and empty, has been viewed in both themes at 360px, 1280px and 1920px.
- `npm run build` in `ui/` succeeds and strict type checking reports no errors.
- One test covers each of 1.2, 2.3, 3.1, 4.3 and 4.5.
