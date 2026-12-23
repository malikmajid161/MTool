// Shared contract between the Mtool backend and the UI.
// The backend owns this file. The UI imports types from here and never edits it.

export type Verdict = "PASS" | "VIOLATION" | "UNSTABLE" | "BASELINE_FAILED" | "INCONCLUSIVE";
export type StageId = "browser" | "api" | "database";
export type RunId = "working-1" | "working-2" | "failing";
/** identity: names a record. time: a clock value. input: chosen by the case. result: everything else. */
export type FieldKind = "identity" | "time" | "input" | "result";
export type Scalar = string | number | boolean | null;

export interface Rule {
  id: string;
  statement: string;
  left: { stage: StageId; field: string };
  right: { stage: StageId; field: string };
}

/** One link in the chain. Rules are listed in data-flow order; the first broken one decides the stage. */
export interface StageRule {
  id: string;
  statement: string;
  /** "expected" is a value written in the manifest for that case. */
  left: { source: StageId | "expected"; field: string };
  /** The stage that this rule judges. */
  right: { source: StageId; field: string };
}

export interface StageResult extends RuleResult {
  rule_id: string;
  statement: string;
  /** Ready to display, for example "expected total" or "api confirmed_total". */
  left_label: string;
  right_label: string;
}

export interface RuleResult {
  outcome: "held" | "violated" | "not_evaluated";
  /** Raw values exactly as captured. null means the value was missing. */
  left: Scalar;
  right: Scalar;
  /** Stage where the violation is observed. This does not name the cause. */
  observed_at: StageId | null;
  message: string;
}

export interface BrowserStage {
  captured: boolean;
  observed_at: string | null;
  /** Text of the page's status message, exactly as shown. */
  outcome: string | null;
  fields: Record<string, Scalar>;
  /** GET this path for a PNG. null when no screenshot exists. */
  screenshot: string | null;
}

export interface ApiStage {
  captured: boolean;
  observed_at: string | null;
  method: string | null;
  path: string | null;
  status: number | null;
  request_body: unknown;
  response_body: unknown;
  fields: Record<string, Scalar>;
}

export interface DatabaseReading {
  observed_at: string;
  row: Record<string, Scalar> | null;
}

export interface DatabaseStage {
  captured: boolean;
  sql: string;
  params: Scalar[];
  /** First reading when the row appears, then one more after the settle time. */
  readings: DatabaseReading[];
  /** true when the two readings differ. */
  changed_after_first_reading: boolean;
  /** Names of the fields that differ between the first and the last reading, removed fields included. */
  changed_fields: string[];
  /** Taken from the last reading. */
  fields: Record<string, Scalar>;
}

export interface Link {
  from: StageId;
  to: StageId | "logs";
  field: string;
  /** exact: both sides carry the same raw ID. missing: one side has none. mismatch: IDs differ. */
  basis: "exact" | "missing" | "mismatch";
  value: Scalar;
}

export interface Run {
  run_id: RunId;
  role: "working" | "failing";
  label: string;
  inputs: Record<string, Scalar>;
  /** Correct values for this case, from the manifest. Empty when none were given. */
  expected: Record<string, Scalar>;
  browser: BrowserStage;
  api: ApiStage;
  database: DatabaseStage;
  links: Link[];
  /** Backend log lines that contain this run's order_id. */
  logs: string[];
  /** Result of check.rule, the saved-equals-confirmed comparison. */
  rule: RuleResult;
  /** Results of every stage rule, in check.stage_rules order. */
  stage_results: StageResult[];
  /** Reasons why evidence could not be collected. Empty when complete. */
  problems: string[];
}

export interface FieldComparison {
  stage: StageId;
  field: string;
  kind: FieldKind;
  /** Display values. Identity fields use labels such as order_1; raw values stay in runs[]. */
  values: Record<RunId, Scalar>;
  /** true when the two working runs differ. Such a field is flagged, never hidden. */
  varies_between_working_runs: boolean;
  /** true when the failing case differs from the first working run. */
  differs_in_failing_case: boolean;
}

export interface RawDifference {
  stage: StageId;
  field: string;
  working: Scalar;
  failing: Scalar;
}

export interface Violation {
  run_id: RunId;
  rule_id: string;
  statement: string;
  observed_at: StageId;
  left_label: string;
  right_label: string;
  left: Scalar;
  right: Scalar;
  message: string;
  /** Always present: the responsible code was not investigated. */
  limit: string;
}

export interface Check {
  schema_version: 1;
  check_id: string;
  build: string;
  status: "running" | "finished" | "error";
  started_at: string;
  finished_at: string | null;
  manifest_sha256: string;
  rule: Rule;
  stage_rules: StageRule[];
  /** null while running and after an error. */
  verdict: Verdict | null;
  /** One sentence. Safe to use as the page headline. */
  summary: string;
  runs: Run[];
  comparison: FieldComparison[];
  first_raw_difference: RawDifference | null;
  violation: Violation | null;
  /** Set only when status is "error": Mtool itself could not finish. */
  error: string | null;
}

export interface CheckListItem {
  check_id: string;
  build: string;
  status: Check["status"];
  verdict: Verdict | null;
  summary: string;
  started_at: string;
  finished_at: string | null;
}

/** Checks that Mtool starts by itself after a save. The server watches the folder of the active project. */
export interface WatchState {
  project_id: string;
  active: boolean;
  build: string | null;
  since: string | null;
  last_change: { file: string; at: string } | null;
  last_check_id: string | null;
  checks_started: number;
  message: string;
}

export interface Project {
  /** Belongs to the folder. Two folders with the same settings have different IDs. The server always sends it. */
  project_id?: string;
  /** Full path, so that a person can see which copy is tested. */
  folder?: string;
  name: string;
  rule: Rule;
  stage_rules: StageRule[];
  builds: { id: string; label: string }[];
  cases: { role: "working" | "failing"; label: string; inputs: Record<string, Scalar>; expected: Record<string, Scalar> }[];
}

/** Sent on the events stream while a check runs. */
export interface ProgressEvent {
  type: "progress" | "done";
  run_id: RunId | null;
  step: string;
  at: string;
}

export interface ApiError {
  /** check_id is present when code is "check_running": the check that is still running. */
  error: { code: string; message: string; job?: { kind: string; id: string }; check_id?: string };
}
