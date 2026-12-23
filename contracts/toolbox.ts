import type { Scalar } from "./evidence.ts";
import type { HealthProblem } from "./health.ts";

/** All tools have the same shape, so one screen can show every tool and one timeline can show every result. */
export type ToolGroup = "browser" | "api" | "database" | "logs" | "ai";
/**
 * inside: Mtool runs it, some after an installation on first use. project: uses what the project has installed.
 * program: must be installed on the computer. service: an address or account of the user.
 */
export type ToolKind = "inside" | "project" | "program" | "service";
export type ToolState = "ready" | "needs_install" | "missing";

export interface ToolField {
  name: string;
  label: string;
  /** secret: show as a password field. The value is never stored. */
  type: "text" | "textarea" | "number" | "select" | "checkbox" | "secret";
  required: boolean;
  default: string;
  options: string[];
  help: string;
}

export interface ToolInfo {
  id: string;
  /** Position in the user's list of 30. */
  number: number;
  name: string;
  group: ToolGroup;
  kind: ToolKind;
  what: string;
  docs: string;
  /** true: the run starts a server and stays until it is stopped. Its result has "session". */
  serves: boolean;
  state: ToolState;
  /** What is missing and what to do about it. Empty when ready. */
  message: string;
  /** Set when Mtool can install the tool after the user's click. */
  install: { packages: string[]; from: "npm" | "PyPI" } | null;
  fields: ToolField[];
}

export interface ToolTable { title: string; columns: string[]; rows: Scalar[][]; /** Rows that were left out. */ more: number }
export interface ToolMetric { name: string; value: number; unit: string; limit: number | null; ok: boolean | null }
export interface ToolSession { session_id: string; tool_id: string; title: string; url: string; started_at: string }

export interface ToolRun {
  schema_version: 1;
  run_id: string;
  tool_id: string;
  tool_name: string;
  title: string;
  status: "running" | "finished" | "error";
  /** passed or failed only when the tool judged something. info: it only showed something. */
  outcome: "passed" | "failed" | "info" | null;
  summary: string;
  started_at: string;
  finished_at: string | null;
  duration_ms: number;
  /** Secrets are replaced by "[hidden]". */
  inputs: Record<string, string>;
  /** Same format as in the health review: file, line, why, fix. */
  problems: HealthProblem[];
  metrics: ToolMetric[];
  tables: ToolTable[];
  /** Output of the tool, shortened. */
  text: string;
  /** What a later step of a project check can keep, such as {"status": 201, "order.id": 7}. */
  values: Record<string, Scalar>;
  /** Files of this run: GET /api/tool-runs/:id/files/:name */
  files: string[];
  session: ToolSession | null;
  /** Only for a project check: one run for each step, in order. */
  steps: ToolRun[];
  error: string | null;
}
export type ToolRunListItem = Pick<ToolRun, "run_id" | "tool_id" | "tool_name" | "title" | "status" | "outcome" | "summary" | "started_at" | "duration_ms">;
export interface ToolEvent { type: "progress" | "done"; step: string; at: string }

/** Steps of different tools in one order. Saved in the project folder "mtool-checks" and belongs in Git. */
export interface NewProjectCheck { name: string; steps: CheckStep[] }
export interface ProjectCheck {
  schema_version: 1;
  id: string;
  name: string;
  steps: CheckStep[];
}
export interface CheckStep {
  tool_id: string;
  title: string;
  /** Values may contain {{name}} from an earlier "keep". Secrets are not saved. Use {{env.NAME}} for them. */
  inputs: Record<string, string>;
  /** Values that later steps can use. The path is one of the run's "values", for example {"order_id": "data.order.id"}. */
  keep: Record<string, string>;
}
