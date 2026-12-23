import { createHash } from "node:crypto";
import type { FieldKind, Rule, Scalar, StageId, StageRule } from "../contracts/evidence.ts";

/**
 * Where something is on the page: a data-testid, or "css=" and a CSS selector.
 * Labels of fields and buttons work the same way, with their visible text instead of a data-testid.
 */
export type Place = string;
/** "number" reads 1,250.50 from a text such as "Total: Rs 1,250.50". */
export type Shown = Place | { at: Place; take: "number" };
/** A path reads a nested value of the response, such as "order.total". */
export type ApiField = string | { name: string; path: string };

export type Step =
  | { action: "goto"; path: string }
  | { action: "fill"; label: string; value: string }
  | { action: "click"; button: string };

export interface Case { role: "working" | "failing"; label: string; inputs: Record<string, Scalar>; expected: Record<string, Scalar> }

/** A page that has a server of its own, such as Vite. */
export interface PageServer {
  /** Folder inside the project, "." for the project itself. */
  folder: string;
  /** Command with {port}. */
  start: string[];
  /** Addresses of the API that are written in the page, such as http://localhost:5000. Mtool replaces them by its own. */
  api_urls: string[];
  /** Beginning of the path that the page's server removes before it asks the API. */
  strip?: string;
  /** Values may use {api} and {port}. */
  env?: Record<string, string>;
}

export interface Manifest {
  name: string;
  /** env may use {port}, {database_url}, {db_host}, {db_port}, {db_user}, {db_password} and {db_name}. */
  app: { start: string[]; ready_path: string; env?: Record<string, string>; /** Folder of the server inside the project. */ folder?: string };
  page?: PageServer;
  /** Prepares the empty database once, before the app starts. SQL files first, then commands. */
  setup_sql?: string[];
  setup?: string[][];
  /** Command that restores the test data before each run. Without it Mtool restores the state after the start. */
  reset?: string[];
  builds: { id: string; label: string; env: Record<string, string> }[];
  cases: Case[];
  flow: Step[];
  browser: { outcome: Place; fields: Record<string, Shown> };
  api: { method: string; path: string; fields: ApiField[] };
  database: {
    sql: string; param: string;
    /** Where the values of the query live. Without it Mtool finds the column by comparing values, which needs several cases. */
    saved_in?: { table: string; key: string; columns: Record<string, string> };
  };
  link_field: string;
  kinds: Record<string, FieldKind>;
  /** In data-flow order. */
  stage_rules: StageRule[];
  /** id of the stage rule shown for every run. It compares two stages. */
  primary_rule: string;
  /** Folders with the app's own code. Needed to locate code and test a fix. */
  source: string[];
  /** Harmless value of each input. Used to find which inputs trigger a failure. */
  neutral: Record<string, Scalar>;
  /** More inputs with their correct values. They widen an investigation and guard a fix. */
  known_cases: { label: string; inputs: Record<string, Scalar>; expected: Record<string, Scalar> }[];
  timeouts: { step_ms: number; database_wait_ms: number; settle_ms: number; start_ms?: number };
}

const outside = (path: string) => /^([\\/]|[a-z]:)|(^|[\\/])\.\.([\\/]|$)/i.test(path);

const REQUIRED: [string, "string" | "number" | "list" | "object"][] = [
  ["name", "string"], ["app.start", "list"], ["app.ready_path", "string"], ["builds", "list"], ["cases", "list"],
  ["flow", "list"], ["browser.outcome", "string"], ["browser.fields", "object"], ["api.method", "string"], ["api.path", "string"],
  ["api.fields", "list"], ["database.sql", "string"], ["database.param", "string"], ["link_field", "string"], ["kinds", "object"],
  ["stage_rules", "list"], ["primary_rule", "string"],
  ["timeouts.step_ms", "number"], ["timeouts.database_wait_ms", "number"], ["timeouts.settle_ms", "number"],
];

export function parseManifest(text: string): Manifest {
  let data: unknown;
  try { data = JSON.parse(text); } catch (e) { throw new Error(`Manifest is not valid JSON: ${(e as Error).message}`); }
  for (const [path, type] of REQUIRED) {
    const value = path.split(".").reduce<unknown>((o, key) => (o as Record<string, unknown> | undefined)?.[key], data);
    const ok = type === "list" ? Array.isArray(value) && value.length > 0
      : type === "object" ? typeof value === "object" && value !== null && !Array.isArray(value)
      : typeof value === type && value !== "";
    if (!ok) throw new Error(`Manifest field "${path}" is missing or is not a ${type}`);
  }
  const manifest = data as Manifest;
  for (const role of ["working", "failing"]) {
    if (manifest.cases.filter((c) => c.role === role).length !== 1) throw new Error(`Manifest field "cases" needs exactly one ${role} case`);
  }
  const STAGES: unknown[] = ["browser", "api", "database"];
  const bad = (path: string, need: string) => new Error(`Manifest field "${path}" ${need}`);
  manifest.stage_rules.forEach((rule, i) => {
    const at = `stage_rules[${i}]`;
    for (const key of ["id", "statement"] as const) if (typeof rule?.[key] !== "string" || !rule[key]) throw bad(`${at}.${key}`, "is missing");
    for (const side of ["left", "right"] as const) {
      const { source, field } = rule[side] ?? {};
      if (!STAGES.includes(source) && !(side === "left" && source === "expected")) throw bad(`${at}.${side}.source`, `must be browser, api or database${side === "left" ? ", or expected" : ""}`);
      if (typeof field !== "string" || !field) throw bad(`${at}.${side}.field`, "is missing");
    }
    if (rule.left.source === "expected") {
      const lacking = manifest.cases.find((c) => c.expected?.[rule.left.field] === undefined);
      if (lacking) throw bad(`expected.${rule.left.field}`, `is missing in the ${lacking.role} case, and rule "${rule.id}" uses it`);
    }
  });
  if (new Set(manifest.stage_rules.map((r) => r.id)).size !== manifest.stage_rules.length) throw bad("stage_rules", "has a repeated id");
  const primary = manifest.stage_rules.find((r) => r.id === manifest.primary_rule);
  if (!primary || primary.left.source === "expected") throw bad("primary_rule", "must be the id of a stage rule that compares two stages");
  const texts = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x);
  if (manifest.reset !== undefined && !texts(manifest.reset)) throw bad("reset", "must be a command, such as [\"node\", \"reset.js\"]");
  if (manifest.setup !== undefined && !(Array.isArray(manifest.setup) && manifest.setup.every(texts))) throw bad("setup", "must be a list of commands");
  if (manifest.setup_sql !== undefined && !(Array.isArray(manifest.setup_sql) && manifest.setup_sql.every((f) => typeof f === "string" && /\.sql$/i.test(f) && !outside(f)))) throw bad("setup_sql", "must list .sql files inside this project");
  if (manifest.app.folder !== undefined && (typeof manifest.app.folder !== "string" || !manifest.app.folder || outside(manifest.app.folder))) throw bad("app.folder", "must be a folder inside this project");
  if (manifest.page !== undefined) {
    const { folder, start, api_urls } = manifest.page ?? {};
    if (typeof folder !== "string" || !folder || outside(folder)) throw bad("page.folder", "must be a folder inside this project");
    if (!texts(start) || !start.some((x) => x.includes("{port}")) ) throw bad("page.start", "must be a command with {port}");
    if (!Array.isArray(api_urls) || api_urls.some((u) => typeof u !== "string" || !/^https?:\/\/[^/]+$/.test(u))) throw bad("page.api_urls", "must list addresses such as http://localhost:5000");
  }
  for (const c of manifest.cases) c.expected ??= {};
  manifest.source ??= [];
  manifest.neutral ??= {};
  manifest.known_cases ??= [];
  if (!Array.isArray(manifest.source) || manifest.source.some((s) => typeof s !== "string" || !s || outside(s))) throw bad("source", "must list folders inside this project");
  const inputs = Object.keys(manifest.cases[0]!.inputs).sort().join();
  if (!Array.isArray(manifest.known_cases)) throw bad("known_cases", "must be a list");
  manifest.known_cases.forEach((c, i) => {
    if (typeof c?.label !== "string" || Object.keys(c.inputs ?? {}).sort().join() !== inputs) throw bad(`known_cases[${i}]`, "needs a label and the same inputs as the cases");
    c.expected ??= {};
  });
  return manifest;
}

export function toRule(rules: StageRule[], id: string): Rule {
  const { statement, left, right } = rules.find((r) => r.id === id)!;
  return { id, statement, left: { stage: left.source as StageId, field: left.field }, right: { stage: right.source, field: right.field } };
}

export const hashManifest = (text: string) => createHash("sha256").update(text).digest("hex");
