import { createHash } from "node:crypto";
import type { FieldKind, Rule, Scalar } from "../contracts/evidence.ts";

export type Step =
  | { action: "goto"; path: string }
  | { action: "fill"; label: string; value: string }
  | { action: "click"; button: string };

export interface Case { role: "working" | "failing"; label: string; inputs: Record<string, Scalar> }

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
  rule: Rule;
  timeouts: { step_ms: number; database_wait_ms: number; settle_ms: number };
}

const REQUIRED: [string, "string" | "number" | "list" | "object"][] = [
  ["name", "string"], ["app.start", "list"], ["app.ready_path", "string"], ["reset", "list"], ["builds", "list"], ["cases", "list"],
  ["flow", "list"], ["browser.outcome", "string"], ["browser.fields", "object"], ["api.method", "string"], ["api.path", "string"],
  ["api.fields", "list"], ["database.sql", "string"], ["database.param", "string"], ["link_field", "string"], ["kinds", "object"],
  ["rule.id", "string"], ["rule.statement", "string"], ["rule.left.stage", "string"], ["rule.left.field", "string"],
  ["rule.right.stage", "string"], ["rule.right.field", "string"],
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
  for (const side of ["left", "right"] as const) {
    if (!["browser", "api", "database"].includes(manifest.rule[side].stage)) throw new Error(`Manifest field "rule.${side}.stage" must be browser, api or database`);
  }
  for (const role of ["working", "failing"]) {
    if (manifest.cases.filter((c) => c.role === role).length !== 1) throw new Error(`Manifest field "cases" needs exactly one ${role} case`);
  }
  return manifest;
}

export const hashManifest = (text: string) => createHash("sha256").update(text).digest("hex");
