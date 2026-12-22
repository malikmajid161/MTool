import type { Check, FieldComparison, FieldKind, Link, Run, RunId, Scalar, StageId, StageResult, StageRule } from "../contracts/evidence.ts";

const STAGES: StageId[] = ["browser", "api", "database"];
const LIMIT = "Mtool observed where the values stop matching. The responsible code was not investigated.";
type Kinds = Readonly<Record<string, FieldKind>>;

/** "900", 900 and "900.00" are the same amount. Compared as text, so no rounding is involved. */
function amount(value: Scalar): string {
  const text = String(value);
  const m = /^(-?)0*(\d+)(?:\.(\d*?)0*)?$/.exec(text);
  return m ? `${m[1]}${m[2]}${m[3] ? `.${m[3]}` : ""}` : text;
}

const missing = (v: Scalar | undefined): v is null | undefined => v === null || v === undefined;

export function linkStages(run: Run, field: string): Link[] {
  const api = run.api.fields[field] ?? null;
  const compare = (to: StageId, other: Scalar): Link => ({
    from: "api", to, field, value: api,
    basis: missing(api) || missing(other) ? "missing" : api === other ? "exact" : "mismatch",
  });
  return [
    compare("browser", run.browser.fields[field] ?? null),
    compare("database", run.database.fields[field] ?? null),
    { from: "api", to: "logs", field, value: api, basis: !missing(api) && run.logs.length ? "exact" : "missing" },
  ];
}

function evaluate(run: Run, rule: StageRule): StageResult {
  const read = (source: StageId | "expected", field: string) => (source === "expected" ? run.expected : run[source].fields)[field] ?? null;
  const left = read(rule.left.source, rule.left.field);
  const right = read(rule.right.source, rule.right.field);
  const stage = rule.right.source;
  const left_label = `${rule.left.source} ${rule.left.field}`;
  const right_label = `${stage} ${rule.right.field}`;
  const result = (outcome: StageResult["outcome"], message: string): StageResult => ({
    rule_id: rule.id, statement: rule.statement, left_label, right_label, outcome, left, right, observed_at: outcome === "violated" ? stage : null, message,
  });

  if (missing(left)) return result("not_evaluated", `Missing evidence: ${left_label}`);
  if (stage === "database" && run.database.captured && run.database.readings.at(-1)?.row === null) {
    return result("violated", `${left_label} is ${left}, but no database row exists: order not saved`);
  }
  if (missing(right)) return result("not_evaluated", `Missing evidence: ${right_label}`);

  const early = stage === "database" && run.database.changed_after_first_reading ? run.database.readings[0]?.row?.[rule.right.field] : undefined;
  const change = missing(early) || amount(early) === amount(right) ? "" : `. The row first held ${early} and changed after it was saved`;
  return result(amount(left) === amount(right) ? "held" : "violated", `${left_label} is ${left}; ${right_label} is ${right}${change}`);
}

/** The first rule that did not hold decides the run. A later gap cannot hide an earlier violation. */
const decisive = (run: Run) => run.stage_results.find((r) => r.outcome !== "held");

/** Replaces raw IDs with order_1, order_2 in order of first appearance inside one run. */
function labeller(field: string) {
  const seen: Scalar[] = [];
  return (value: Scalar): Scalar => {
    if (missing(value)) return null;
    if (!seen.includes(value)) seen.push(value);
    return `${field.replace(/_id$/, "")}_${seen.indexOf(value) + 1}`;
  };
}

function compare(runs: Run[], kinds: Kinds): FieldComparison[] {
  const [first, second, failing] = runs as [Run, Run, Run];
  const labels = new Map<string, (v: Scalar) => Scalar>();
  const result: FieldComparison[] = [];
  for (const stage of STAGES) {
    const read = (run: Run) => (stage === "browser" ? { outcome: run.browser.outcome, ...run.browser.fields } : run[stage].fields);
    const fields = new Set(runs.flatMap((run) => Object.keys(read(run))));
    for (const field of fields) {
      const kind = kinds[field] ?? "result";
      const raw = (run: Run): Scalar => read(run)[field] ?? null;
      const show = (run: Run): Scalar => {
        if (kind !== "identity") return raw(run);
        const key = `${run.run_id}/${field}`;
        if (!labels.has(key)) labels.set(key, labeller(field));
        return labels.get(key)!(raw(run));
      };
      result.push({
        stage, field, kind,
        values: Object.fromEntries(runs.map((run) => [run.run_id, show(run)])) as Record<RunId, Scalar>,
        varies_between_working_runs: raw(first) !== raw(second),
        differs_in_failing_case: raw(first) !== raw(failing),
      });
    }
  }
  return result;
}

type Analysis = Pick<Check, "verdict" | "summary" | "comparison" | "first_raw_difference" | "violation">;

export const sameAmount = (a: Scalar | undefined, b: Scalar | undefined) => !missing(a) && !missing(b) && amount(a) === amount(b);

/** Fills the links and rule results of one run. */
export function judge(run: Run, rules: StageRule[], primary: string, linkField: string) {
  run.links = linkStages(run, linkField);
  run.stage_results = rules.map((rule) => evaluate(run, rule));
  const { outcome, left, right, observed_at, message } = run.stage_results.find((r) => r.rule_id === primary)!;
  run.rule = { outcome, left, right, observed_at, message };
}

/** Fills each run's rule results, then decides one verdict for the check. */
export function analyze(runs: Run[], rules: StageRule[], primary: string, kinds: Kinds, linkField = "order_id"): Analysis {
  for (const run of runs) judge(run, rules, primary, linkField);
  const comparison = compare(runs, kinds);
  const natural = comparison.find((c) => c.kind === "result" && c.differs_in_failing_case);
  const base = {
    comparison, violation: null,
    first_raw_difference: natural ? { stage: natural.stage, field: natural.field, working: natural.values["working-1"], failing: natural.values.failing } : null,
  };

  // Order matters: a verdict about the app is only given when the evidence and the working case can be trusted.
  for (const run of runs) {
    const mismatch = run.links.find((l) => l.basis === "mismatch");
    if (mismatch) return { ...base, verdict: "INCONCLUSIVE", summary: `${run.run_id}: ${linkField} differs between ${mismatch.from} and ${mismatch.to}, so the evidence may belong to different records.` };
    const first = decisive(run);
    if (first?.outcome === "not_evaluated") return { ...base, verdict: "INCONCLUSIVE", summary: `${run.run_id}: ${[first.message, ...run.problems].join(". ")}.` };
  }
  const unstable = comparison.find((c) => c.kind === "result" && c.varies_between_working_runs);
  if (unstable) return { ...base, verdict: "UNSTABLE", summary: `Two identical working runs gave different results: ${unstable.stage} ${unstable.field} was ${unstable.values["working-1"]}, then ${unstable.values["working-2"]}.` };

  const run = runs.find(decisive);
  if (!run) return { ...base, verdict: "PASS", summary: "Every rule held in all three runs." };
  const { rule_id, statement, left_label, right_label, left, right, message, observed_at } = decisive(run)!;
  if (run.role === "working") return { ...base, verdict: "BASELINE_FAILED", summary: `The working case already breaks a rule: ${message}.` };
  return {
    ...base, verdict: "VIOLATION",
    summary: `Rule broken, first seen at ${observed_at}: ${message}.`,
    violation: { run_id: run.run_id, rule_id, statement, observed_at: observed_at!, left_label, right_label, left, right, message, limit: LIMIT },
  };
}
