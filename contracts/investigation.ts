// Shared contract for investigations and recipes. Owned by the backend, imported by the UI.
import type { Run, Scalar, StageId, StageResult } from "./evidence.ts";

/**
 * observed: the failure is confirmed. localized: the trigger and the write or code are known.
 * verified: a change removed the failure and restoring the code brought it back.
 */
export type FindingStatus = "observed" | "localized" | "verified" | "inconclusive";

export interface EvidenceRef {
  kind: "check" | "experiment" | "write" | "code" | "verification";
  /** ID of the item in this investigation. For "check", the check_id. */
  id: string;
  text: string;
}

export interface Suspect {
  id: string;
  title: string;
  /** What must be seen if this suspect is right. Written before the experiment runs. */
  prediction: string;
  status: "open" | "rejected" | "supported" | "verified";
  /** Why the status is what it is. Empty while open. */
  reason: string;
  evidence: EvidenceRef[];
}

export interface Experiment {
  id: string;
  question: string;
  inputs: Record<string, Scalar>;
  /** Inputs that keep their failing value. All others are neutral. */
  kept: string[];
  /** What each suspect predicts, recorded before the run. */
  predictions: { suspect_id: string; predicts: "held" | "violated" }[];
  /** Result of the investigated rule only. not_evaluated never counts for or against a suspect. */
  outcome: "held" | "violated" | "not_evaluated";
  message: string;
  /** false when this result was already known from the check and no new run was needed. */
  executed: boolean;
  run: Run | null;
}

/** One row change, recorded inside the disposable database. */
export interface DatabaseWrite {
  id: string;
  at: string;
  /** Milliseconds after the first write of this run. */
  offset_ms: number;
  operation: "INSERT" | "UPDATE" | "DELETE";
  table: string;
  transaction_id: string;
  application: string;
  /** SQL text as the database received it. */
  statement: string;
  changes: { field: string; before: Scalar; after: Scalar }[];
  /** true when this write left the judged value wrong. */
  wrote_wrong_value: boolean;
}

export interface CodeLocation {
  id: string;
  file: string;
  start_line: number;
  end_line: number;
  /** Surrounding source. first_line is the line number of the first entry. */
  first_line: number;
  lines: string[];
  /** statement: the exact SQL text is here. mention: only the field or route name is here. */
  match: "statement" | "mention";
}

export interface Proposal {
  id: string;
  author: "ai" | "developer";
  file: string;
  before: string;
  after: string;
  /** Unified diff, ready to display. */
  diff: string;
  explanation: string;
  /** Nothing runs until the developer starts it. */
  status: "waiting" | "running" | "verified" | "failed" | "invalid";
  verification: Verification | null;
}

export interface VerificationPhase {
  phase: "baseline" | "changed" | "restored";
  expected: "violated" | "held";
  cases: { label: string; role: "failing" | "control"; inputs: Record<string, Scalar>; outcome: "held" | "violated" | "not_evaluated"; message: string }[];
  passed: boolean;
}

export interface Verification {
  phases: VerificationPhase[];
  verified: boolean;
  /** One sentence, limited to the conditions that were tested. */
  conclusion: string;
}

export interface Investigation {
  schema_version: 1;
  investigation_id: string;
  check_id: string;
  build: string;
  status: "running" | "finished" | "error";
  finding: FindingStatus;
  started_at: string;
  finished_at: string | null;
  /** The rule under investigation. */
  rule_id: string;
  rule_statement: string;
  observed_at: StageId;
  summary: string;
  /** Smallest failing set of inputs, for example ["coupon", "quantity"]. null until known. */
  trigger: { inputs: Record<string, Scalar>; kept: string[]; statement: string } | null;
  suspects: Suspect[];
  experiments: Experiment[];
  writes: DatabaseWrite[];
  code: CodeLocation[];
  proposals: Proposal[];
  ai: { status: "off" | "ready" | "running" | "failed"; model: string | null; message: string; calls: number; tokens: number };
  /** What this investigation did not test. */
  limits: string[];
  error: string | null;
}

export interface InvestigationListItem {
  investigation_id: string;
  check_id: string;
  build: string;
  status: Investigation["status"];
  finding: FindingStatus;
  summary: string;
  started_at: string;
}

export interface InvestigationEvent {
  type: "progress" | "done";
  /** Reload the investigation when this arrives. */
  step: string;
  at: string;
}

export interface NewProposal { file: string; before: string; after: string; explanation: string }

export interface RecipeCase { label: string; role: "failing" | "control"; inputs: Record<string, Scalar>; expected: Record<string, Scalar> }

export interface Recipe {
  schema_version: 1;
  recipe_id: string;
  name: string;
  created_at: string;
  investigation_id: string;
  rule_statement: string;
  cases: RecipeCase[];
  /** draft: only seen failing. verified: failed on the broken code and passed on the changed code. */
  status: "draft" | "verified";
  proof: { failed_on: string; passed_on: string } | null;
}

export interface RecipeRun {
  recipe_id: string;
  build: string;
  status: "passed" | "failed" | "inconclusive" | "error";
  started_at: string;
  finished_at: string;
  cases: { label: string; role: "failing" | "control"; inputs: Record<string, Scalar>; results: StageResult[]; outcome: "held" | "violated" | "not_evaluated"; message: string }[];
  message: string;
}

