import { createHash } from "node:crypto";
import type { FieldKind, Rule, Scalar, StageId, StageRule } from "../contracts/evidence.ts";

export type Step =
  | { action: "goto"; path: string }
  | { action: "fill"; label: string; value: string }
  | { action: "click"; button: string };

export interface Case { role: "working" | "failing"; label: string; inputs: Record<string, Scalar>; expected: Record<string, Scalar> }

export interface Manifest {
  name: string;
  app: { start: string[]; ready_path: string };
  reset: string[];
  builds: { id: string; label: string; env: Record<string, string> }[];
  cases: Case[];
  flow: Step[];
  /** Values are data-testid names. */
  browser: { outcome: string; fields: Record<string, string> };
  api: { method: string; path: string; fields: string[] };
  database: { sql: string; param: string };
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
  timeouts: { step_ms: number; database_wait_ms: number; settle_ms: number };
}

const REQUIRED: [string, "string" | "number" | "list" | "object"][] = [
  ["name", "string"], ["app.start", "list"], ["app.ready_path", "string"], ["reset", "list"], ["builds", "list"], ["cases", "list"],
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
  for (const c of manifest.cases) c.expected ??= {};
  manifest.source ??= [];
  manifest.neutral ??= {};
  manifest.known_cases ??= [];
  if (!Array.isArray(manifest.source) || manifest.source.some((s) => typeof s !== "string" || !s || /^([\\/]|[a-z]:)|(^|[\\/])\.\.([\\/]|$)/i.test(s))) throw bad("source", "must list folders inside this project");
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
