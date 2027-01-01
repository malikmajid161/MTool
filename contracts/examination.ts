import type { AreaResult, HealthProblem, HealthSeverity } from "./health.ts";

/** One look at a whole project of any kind. It chooses its own steps, connects their results and remembers them. */
export type StepStatus = "waiting" | "running" | "done" | "reused" | "blocked" | "skipped";
/** needs_permission: allow_runs is off. missing_packages: something has to be installed. unsafe: it could reach real data. unsupported: Mtool has no step for this kind yet. */
export type StepReason = "needs_permission" | "missing_packages" | "unsafe" | "failed_to_start" | "unsupported" | "stopped" | "failed";
export interface ExaminationStep {
  id: string;
  name: string;
  /** Why the agent chose this step for this project. */
  why: string;
  /** reused: nothing that this step looks at has changed, so the last result counts. blocked: something is missing, see message. */
  status: StepStatus;
  message: string;
  /** Set when the step is blocked or skipped. */
  reason: StepReason | null;
  /** The tools of the toolbox that did the work. */
  tools: string[];
  found: number;
  duration_ms: number;
  /** How many source files the result of this step covers. Only on steps that are "done" or "reused". */
  checked?: { files: number; /** The first 100 of them. */ names?: string[] };
}

export interface ExaminedProblem extends HealthProblem {
  /** new: not seen before. known: seen in an earlier run. returned: it was fixed once and is back. */
  state: "new" | "known" | "returned";
  first_seen: string;
  /** The step that found it: the id of an ExaminationStep. */
  step?: string;
  /** ran: a tool or the app showed it while running. read: it was found in the code. */
  proof: "ran" | "read";
  /** Other findings at the same place, by ID. Two independent findings make a real cause more likely. */
  related: string[];
  /** A fix that a model proposed and a real re-run proved. Absent when none was proven (no AI key, or nothing certain). */
  repair?: { verified: true; plan_id: string; diff: string; retest: string };
  /** The commit that last changed the line this finding sits on — who to ask about it. Absent when the line is uncommitted or the project is not a git repository. */
  introduced?: { commit: string; author: string; date: string; summary: string };
}
export interface FixedProblem { title: string; file: string | null; severity: HealthSeverity; first_seen: string; /** Its step ran again and did not find it any more. */ fixed_at: string }

/** A file where several signs meet. No single tool sees this. */
export interface RiskFile { file: string; problems: number; areas: string[]; changes: number | null; tested: boolean; reason: string }

/** The project companion: what the project is made of, read without running it. Works for any language. */
export interface Survey {
  /** Languages found, by how much code is in each, most first. */
  languages: { name: string; files: number; lines: number; share: number }[];
  /** Frameworks and tools recognised from manifests, imports or config files. */
  frameworks: { name: string; kind: "framework" | "runtime" | "database" | "build" | "test" | "infra"; where: string }[];
  /** The top folders and what each seems to be for. */
  structure: { path: string; role: string; files: number }[];
  /** Groups of files with identical content. The first is kept, the rest are copies. */
  duplicates: { bytes: number; files: string[] }[];
  /** Files that look like clutter: build output, logs, editor and OS leftovers, committed archives. */
  extra: { file: string; why: string; bytes: number }[];
  /** Source files whose name is never imported or referenced elsewhere — possibly unused. A guess, not a verdict. */
  unreferenced: { file: string; why: string }[];
  /** The git remote and working state, when the folder is a git repository. */
  git: { remote: string | null; host: string | null; branch: string | null; uncommitted: number; last_commit: string | null } | null;
  totals: { files: number; folders: number; lines: number; bytes: number };
  /** True when the project is larger than the scan limit, so the counts above cover only part of it. */
  truncated: boolean;
}
export interface ProjectPart { folder: string; kind: "page" | "service" | "package"; name: string; what: string; /** What is missing before it can run, for example "requirements.txt". */ missing: string[] }

export interface BehaviorProof {
  status: "verified" | "unverified" | "failed";
  checks: string[];
  message: string;
}

export interface RepairResult {
  behavior?: BehaviorProof;
  /** A comparison observes a matching file without inferring who created it. */
  kind: "applied" | "matched";
  source: string;
  report: string;
  original: string;
  folder: string;
  problem: string;
  title: string;
  file: string;
  at: string;
  /** The change was taken back at this time. */
  undone?: string;
}

export interface Examination {
  /** Saved links keep the before and after reports separate. */
  repair_result?: RepairResult;
  last_repair?: RepairResult;
  siteCheckIds?: string[];
  sourceReceipt?: import("./health.ts").SourceReceipt;
  schema_version: 1;
  examination_id: string;
  folder: string;
  project: string;
  status: "running" | "finished" | "stopped" | "error";
  started_at: string;
  finished_at: string | null;
  /** false: the code was only read. */
  runs: boolean;
  /** Whether a model was used to propose fixes. */
  hadAi?: boolean;
  parts: ProjectPart[];
  /** What the project is made of, read without running it. Present once the survey step has run. */
  survey?: Survey;
  steps: ExaminationStep[];
  areas: AreaResult[];
  /** Most important first. */
  problems: ExaminedProblem[];
  fixed: FixedProblem[];
  risks: RiskFile[];
  verdict: "healthy" | "needs_work" | "broken" | null;
  summary: string;
  /** Time that the reused steps took when they last ran. */
  saved_ms: number;
  /** What nobody looked at, and why. */
  limits: string[];
  error: string | null;
  /** Summary of the verifier agent run. */
  verification?: { total: number; confirmed: number; suspect: number; needs_human: number };
}
export interface ExaminationEvent { type: "progress" | "done"; step: string; at: string; /** GET this path for a picture of what the browser shows. */ shot?: string }
export type ExaminationListItem = Pick<Examination, "examination_id" | "folder" | "project" | "status" | "verdict" | "summary" | "started_at">;
