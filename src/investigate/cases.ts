import type { Browser } from "playwright-core";
import { join } from "node:path";
import type { Run, Scalar } from "../../contracts/evidence.ts";
import { judge } from "../analyze.ts";
import { captureRun } from "../capture.ts";
import type { Environment } from "../environment.ts";
import type { Manifest } from "../manifest.ts";
import { installAudit, readWrites, type RawWrite } from "./audit.ts";
import type { Outcome } from "./isolate.ts";

export type Inputs = Record<string, Scalar>;
export const sameInputs = (a: Inputs, b: Inputs) => Object.keys(a).every((k) => String(a[k] ?? "") === String(b[k] ?? ""));

/** A case whose correct values are written in the manifest, or the bare inputs when they are not. */
export function describeCase(m: Manifest, inputs: Inputs): { label: string; expected: Record<string, Scalar> } {
  const known = [...m.cases, ...m.known_cases].find((c) => sameInputs(c.inputs, inputs));
  return known ?? { label: Object.entries(inputs).map(([k, v]) => `${k} ${v === "" ? "empty" : v}`).join(", "), expected: {} };
}

/**
 * Neighbours of a failing case. They catch a change that only handles the tested numbers.
 * Used when the manifest has no further cases. An input that the app refuses is dropped before the change is judged.
 */
export function nearby(inputs: Inputs): Inputs[] {
  return Object.entries(inputs).filter(([, v]) => typeof v === "number" && Number.isInteger(v)).slice(0, 2).flatMap(([name, v]) => [1, 3].map((step) => ({ ...inputs, [name]: (v as number) + step })));
}

export interface CaseRunner { browser: Browser; env: Environment; manifest: Manifest; folder: string; url: (name: string) => string }

/** Places one order from a fresh state and judges it. Records the writes when asked. */
export async function runCase(r: CaseRunner, name: string, role: Run["role"], inputs: Inputs, track = false): Promise<{ run: Run; writes: RawWrite[] }> {
  const { label, expected } = describeCase(r.manifest, inputs);
  const run = await captureRun({
    browser: r.browser, env: r.env, manifest: r.manifest, runId: role === "working" ? "working-1" : "failing", testCase: { role, label, inputs, expected },
    screenshotFile: join(r.folder, `${name}.png`), screenshotUrl: r.url(name), onStep: () => {},
    ...(track && { onReady: () => installAudit(r.env.databaseUrl) }),
  });
  judge(run, r.manifest.stage_rules, r.manifest.primary_rule, r.manifest.link_field);
  const id = run.api.fields[r.manifest.link_field] ?? null;
  return { run, writes: track && id !== null ? await readWrites(r.env.databaseUrl, id, r.manifest.link_field, r.manifest.database.saved_in) : [] };
}

/** Result of one rule. Evidence from different records never counts. */
export function outcomeOf(run: Run, rule_id: string): { outcome: Outcome; message: string } {
  if (run.links.some((l) => l.basis === "mismatch")) return { outcome: "not_evaluated", message: "The evidence belongs to different records" };
  const result = run.stage_results.find((s) => s.rule_id === rule_id)!;
  return { outcome: result.outcome, message: [result.message, ...(result.outcome === "not_evaluated" ? run.problems : [])].join(". ") };
}

/**
 * Result of a case against every rule. The rule under test must be evaluated.
 * A rule without a correct value in the manifest is left out.
 */
export function outcomeOfAll(run: Run, rule_id: string): { outcome: Outcome; message: string } {
  const main = outcomeOf(run, rule_id);
  if (main.outcome === "not_evaluated") return main;
  const broken = run.stage_results.find((s) => s.outcome === "violated");
  return broken ? { outcome: "violated", message: broken.message } : main;
}
