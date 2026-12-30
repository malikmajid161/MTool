// Shared contract for website checks. Owned by the backend, imported by the UI.

export type SiteCategory =
  | "page_error" | "broken_link" | "failed_request" | "accessibility"
  | "mobile_layout" | "speed" | "security" | "content" | "flow";
/** problem: a visitor is affected. warning: worth fixing. note: for information. */
export type SiteSeverity = "problem" | "warning" | "note";

export interface SiteStep {
  action: "goto" | "fill" | "click" | "expect_text";
  /** goto: path or address on the same site. fill: field label. A list takes the text of its option. click: name of a button, link, checkbox or radio button. expect_text: text that must appear. After a click it must be new on the page. */
  target: string;
  /** fill only. */
  value?: string;
  /** fill only. The value is used once and never stored. */
  secret?: boolean;
}

export interface SiteFlow { name: string; steps: SiteStep[] }

export interface NewSiteCheck {
  url: string;
  /** 1 to 50. Default 10. */
  max_pages?: number;
  /** Must be true: the developer owns the site or may test it. */
  allowed: boolean;
  flows?: SiteFlow[];
}

export interface Interaction {
  label: string;
  detail: string;
  state: "observed" | "problem" | "skipped";
  shot?: string;
}

export interface SitePage {
  interactions?: Interaction[];
  controls?: {links:number; forms:number; buttons:number; fields:number};
  page_id: string;
  url: string;
  title: string;
  /** HTTP status. null when the page did not answer. */
  status: number | null;
  metrics: {
    first_byte_ms: number | null;
    dom_ready_ms: number | null;
    load_ms: number | null;
    largest_paint_ms: number | null;
    layout_shift: number | null;
    requests: number;
    bytes: number;
  };
  /** GET these paths for a PNG. */
  screenshots: { desktop: string | null; mobile: string | null };
  error: string | null;
}

export interface SiteFinding {
  id: string;
  category: SiteCategory;
  severity: SiteSeverity;
  title: string;
  /** Who is affected and how. */
  impact: string;
  /** What to change. */
  fix: string;
  page_ids: string[];
  /** Raw proof: an element, an address with its status, or an error text. At most 10. */
  evidence: { page_id: string; text: string }[];
  /** Number of occurrences, including those not listed in evidence. */
  occurrences: number;
}

export interface SiteFlowResult {
  name: string;
  outcome: "passed" | "failed";
  steps: { label: string; outcome: "passed" | "failed" | "not_run"; message: string; duration_ms: number }[];
  screenshot: string | null;
}

export interface SiteCheck {
  /** POST /api/examinations/:id/problems/:pid/website { allow_runs:true } returns a new site_check_id.
   * Only actual same-origin browser responses populate status. A null value is inconclusive. */
  recheck?: { examination_id:string; problem_id:string; project:string; server:string; path:string|null; status:number|null };
  schema_version: 1;
  site_check_id: string;
  url: string;
  status: "running" | "finished" | "error";
  started_at: string;
  finished_at: string | null;
  max_pages: number;
  summary: string;
  counts: { pages: number; problems: number; warnings: number; notes: number };
  pages: SitePage[];
  /** Sorted by severity, then by number of pages affected. */
  findings: SiteFinding[];
  flows: SiteFlowResult[];
  /** What this check did not cover. */
  limits: string[];
  error: string | null;
}

export interface SiteCheckListItem {
  site_check_id: string;
  url: string;
  status: SiteCheck["status"];
  summary: string;
  counts: SiteCheck["counts"];
  started_at: string;
}

export interface SiteEvent {
  shot?: string;
  type: "progress" | "done";
  step: string;
  pages_done: number;
  pages_found: number;
  at: string;
}
