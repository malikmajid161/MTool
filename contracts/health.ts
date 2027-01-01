/** A health review looks at the whole project and names the file and line of each problem. */
export type HealthArea = "types" | "lint" | "tests" | "security" | "packages" | "interface" | "database" | "reliability" | "delivery" | "documents" | "structure" | "opinion";
export type HealthSeverity = "problem" | "warning" | "note";

export interface CodePlace {
  /** Path from the project folder, with "/". */
  file: string;
  line: number;
  /** First line in "lines". */
  first_line: number;
  lines: string[];
  /** exact: a tool or a search named this line. likely: the line fits the element best, but was not proven. */
  certainty: "exact" | "likely";
}

/** A read-only preview of a fix: full content when ready, or an explanation when none is available (e.g. GitHub review cannot authorize an apply). */
export type FixPreview =
  /** diff: the change of an existing file. Absent when the file is new. checked: what ran in the copy, and what did not. */
  | { status: "ready"; file: string; content: string; diff?: string; checked?: string }
  | { status: "unavailable"; reason: string };

export interface HealthProblem {
  /** The suggested or tested change, as a preview the UI can show without a second request. */
  preview?: FixPreview;
  id: string;
  area: HealthArea;
  severity: HealthSeverity;
  title: string;
  /** Who or what is affected. */
  why: string;
  /** What to change, for this place. */
  fix: string;
  /** null when no line can be named. "why" or "evidence" then says what is known. */
  place: CodePlace | null;
  /** Second-reading verdict from the verifier agent. Absent until the verifier runs. */
  verification?: { verdict: "confirmed" | "false-alarm" | "needs-human"; reason: string };
  evidence: string[];
  /** Further places with the same problem. */
  more_places: { file: string; line: number }[];
}

/** One senior role looks at the findings that belong to its work. */
export interface ExpertView {
  role: string;
  group: string;
  /** concerns: see problem_ids. no_concern: its checks found nothing. not_applicable: the project has nothing of this kind. */
  status: "concerns" | "no_concern" | "not_applicable";
  /** The most important point of this role in one sentence. */
  verdict: string;
  problem_ids: string[];
  /** Questions that no tool can answer. A person has to. */
  questions: string[];
}

export interface AreaResult { area: HealthArea; status: "good" | "problems" | "not_checked"; message: string }

export interface SourceOmission {
  reason: "type" | "size" | "policy" | "resource";
  count: number;
  /** At most five relative paths. Private environment files are never named. */
  examples: string[];
}
export interface SourceReceipt {
  seen: number; read: string[]; excluded: number; limited: boolean; unity: boolean;
  /** Scope of this source reader only. Older reports did not record these fields. */
  partial?: boolean;
  omissions?: SourceOmission[];
}
export interface HealthReview {
  /** Exact GitHub checkout used before the temporary copy was removed. */
  revision?: string;
  siteCheckId?: string;
  sourceReceipt?: SourceReceipt;
  schema_version: 1;
  review_id: string;
  project: string;
  status: "running" | "finished" | "error";
  /** broken: something does not work. needs_work: it works, with problems. healthy: no problem in the checked areas. */
  verdict: "healthy" | "needs_work" | "broken" | null;
  summary: string;
  started_at: string;
  finished_at: string | null;
  areas: AreaResult[];
  /** Most important first. */
  problems: HealthProblem[];
  experts: ExpertView[];
  /** Whether a model also read the code. Its remarks have the area "opinion". */
  ai: { used: boolean; model: string | null; message: string };
  /** What the review did not look at. */
  limits: string[];
  error: string | null;
  /** Summary of the verifier agent run, when it ran. */
  verification?: { total: number; confirmed: number; suspect: number; needs_human: number };
}
export type HealthListItem = Pick<HealthReview, "review_id" | "project" | "status" | "verdict" | "summary" | "started_at">;
export interface HealthEvent { type: "progress" | "done"; step: string; at: string }
