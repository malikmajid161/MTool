# Requirements: Paired Run

Status: built from the acceptance test the user gave in chat on 2026-12-23; written review by the user is still open

## Introduction
This spec covers one command that runs a working case twice and a failing case once, then reports where an expected rule is first observed to break. AI, code-level root cause and automatic manifests are outside this spec. The web interface has its own spec in `.specs/workbench-ui/`.

## Glossary
- **Runner**: The Mtool command-line program.
- **Demo_Shop**: The sample order app under test, with a Buggy_Build and a Fixed_Build.
- **Manifest**: The handwritten file that describes the Demo_Shop to the Runner.
- **Working_Case**: Coupon applied, quantity 1.
- **Failing_Case**: The same coupon, quantity 2.
- **Run**: One order placed from a fresh seeded state.
- **Stage**: One place where evidence is observed: Browser, API or Database.
- **Confirmed_Total**: The total in the API response to the order submission.
- **Saved_Total**: The total in the PostgreSQL row for that order.
- **Rule**: "Saved_Total equals Confirmed_Total."
- **Identity_Field**: A field that names a record, such as `order_id`.
- **Time_Field**: A field that holds a clock value, such as `created_at`.
- **Result_Field**: Any other captured field, such as Saved_Total.
- **Report**: The terminal summary, `report.md` and `evidence.json` from one check.

## Requirements

### Requirement 1: Paired execution
**User Story:** As a developer, I want one command to run the working and failing cases, so that I can compare them under the same conditions.

#### Acceptance Criteria
1.1. WHEN the developer starts a check for a build, THE Runner SHALL execute the Working_Case twice and then the Failing_Case once.
1.2. WHEN a Run begins, THE Runner SHALL restore the same seeded database state.
1.3. THE Runner SHALL take the start command, reset command, cases, evidence sources and Rule from the Manifest.
1.4. IF the Manifest is missing a required field, THEN THE Runner SHALL stop before starting the Demo_Shop and name that field.
1.5. WHEN a check ends or fails, THE Runner SHALL stop every process that the Runner started.

### Requirement 2: Evidence from each stage
**User Story:** As a developer, I want the raw evidence joined by order, so that I can trust that the three totals belong to the same order.

#### Acceptance Criteria
2.1. WHEN a Run submits an order, THE Runner SHALL record the browser outcome, the displayed total and a screenshot.
2.2. WHEN a Run submits an order, THE Runner SHALL record the API request and response that the browser submission produced.
2.3. WHEN the API returns an `order_id`, THE Runner SHALL read the row with that exact `order_id` in a read-only transaction.
2.4. WHEN the row first appears, THE Runner SHALL read the row again after the settle time in the Manifest and record both readings.
2.5. WHEN a Run ends, THE Runner SHALL attach the backend log lines that contain that `order_id`.
2.6. THE Report SHALL state the basis of each link between stages.
2.7. IF the browser and the API show different `order_id` values, THEN THE Runner SHALL report the Run as inconclusive.

### Requirement 3: Varying fields
**User Story:** As a developer, I want varying fields marked, so that nothing important is hidden as noise.

#### Acceptance Criteria
3.1. THE Runner SHALL keep every raw captured value in `evidence.json`.
3.2. THE Report SHALL show an Identity_Field as a label such as `order_1` in the cross-run view.
3.3. WHEN a Time_Field differs between the two Working_Case Runs, THE Report SHALL show the field with a "varies" flag.
3.4. IF a Result_Field differs between the two Working_Case Runs, THEN THE Report SHALL show both values and give the verdict UNSTABLE.

### Requirement 4: Rule and first violation
**User Story:** As a developer, I want natural differences kept apart from violations, so that I look at the right stage.

#### Acceptance Criteria
4.1. THE Runner SHALL apply the same Rule to every Run.
4.2. WHEN the Rule breaks in the Failing_Case, THE Report SHALL name the Stage where the violation is first observed and quote both values.
4.3. THE Report SHALL show the first raw difference between the cases separately from the first violation.
4.4. IF no database row exists for a confirmed order after the wait time in the Manifest, THEN THE Report SHALL give a violation with the text "order not saved".
4.5. IF the Rule breaks in a Working_Case Run, THEN THE Report SHALL give the verdict BASELINE_FAILED.
4.6. IF evidence that the Rule needs cannot be collected, THEN THE Report SHALL give the verdict INCONCLUSIVE and name the missing evidence.
4.7. WHEN the Report names a violation, THE Report SHALL state that the responsible code was not investigated.

### Requirement 5: Report
**User Story:** As a developer, I want the answer and its evidence at the top, so that I do not need to open raw logs.

#### Acceptance Criteria
5.1. WHEN a check ends, THE Runner SHALL print a summary in the terminal and write `report.md` and `evidence.json`.
5.2. THE Report SHALL show the browser outcome, Confirmed_Total and Saved_Total of all three Runs side by side.
5.3. WHEN a violation exists, THE Report SHALL show the API response excerpt, the SQL query and the returned row directly below the verdict.
5.4. WHEN a check ends, THE Runner SHALL exit with code 0 for PASS, 1 for VIOLATION, and 2 for UNSTABLE, BASELINE_FAILED or INCONCLUSIVE.

### Requirement 6: Acceptance
**User Story:** As the project owner, I want proof on both builds, so that a check that always fails or always passes is caught.

#### Acceptance Criteria
6.1. WHEN the Buggy_Build is checked, THE Runner SHALL report both Working_Case Runs as passing and the Failing_Case as a violation observed at the Database Stage.
6.2. WHEN the Fixed_Build is checked, THE Runner SHALL report all three Runs as passing.
6.3. WHEN the developer starts the acceptance command, THE Runner SHALL check both builds with one unchanged Manifest and Rule, and exit with code 0 only if 6.1 and 6.2 both hold.

### Requirement 7: Local API
**User Story:** As the UI owner, I want a local API with a fixed contract, so that the UI can be built in parallel.

#### Acceptance Criteria
7.1. WHEN the developer starts the serve command, THE Runner SHALL answer the routes in `contracts/api.md` on 127.0.0.1 only.
7.2. IF a request carries a Host or Origin from another website, THEN THE Runner SHALL refuse the request with status 403.
7.3. WHILE a check runs, THE Runner SHALL refuse a second check with status 409.
7.4. WHILE a check runs, THE Runner SHALL send each progress step to connected clients.

## Points to confirm
- The browser total is shown but not judged, because the agreed Rule compares only the API and the database.
- Rule violations are reported for the stage where they are seen. A background job that changes the row later is still reported as Database.
