import type { Check, FieldComparison, FieldKind, Link, Rule, RuleResult, Run, RunId, Scalar, StageId } from "../contracts/evidence.ts";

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

function evaluate(run: Run, rule: Rule): RuleResult {
  const left = run[rule.left.stage].fields[rule.left.field] ?? null;
  const right = run[rule.right.stage].fields[rule.right.field] ?? null;
  const later = STAGES.indexOf(rule.left.stage) > STAGES.indexOf(rule.right.stage) ? rule.left.stage : rule.right.stage;
  const none = (message: string): RuleResult => ({ outcome: "not_evaluated", left, right, observed_at: null, message });

  if (missing(left)) return none(`Missing evidence: ${rule.left.stage} ${rule.left.field}`);
  const rowMissing = rule.right.stage === "database" && run.database.captured && run.database.readings.at(-1)?.row === null;
  if (rowMissing) return { outcome: "violated", left, right, observed_at: later, message: `${rule.left.stage} confirmed ${left}, but no database row exists: order not saved` };
  if (missing(right)) return none(`Missing evidence: ${rule.right.stage} ${rule.right.field}`);

  const held = amount(left) === amount(right);
  const early = rule.right.stage === "database" && run.database.changed_after_first_reading ? run.database.readings[0]?.row?.[rule.right.field] : undefined;
  const change = missing(early) || amount(early) === amount(right) ? "" : `. The row first held ${early} and changed after it was saved`;
  return {
    outcome: held ? "held" : "violated", left, right, observed_at: held ? null : later,
    message: `${rule.left.stage} ${rule.left.field} is ${left}; ${rule.right.stage} ${rule.right.field} is ${right}${change}`,
  };
}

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

/** Fills each run's rule result, then decides one verdict for the check. */
export function analyze(runs: Run[], rule: Rule, kinds: Kinds, linkField = "order_id"): Analysis {
  for (const run of runs) {
    run.links = linkStages(run, linkField);
    run.rule = evaluate(run, rule);
  }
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
    if (run.rule.outcome === "not_evaluated") return { ...base, verdict: "INCONCLUSIVE", summary: `${run.run_id}: ${[run.rule.message, ...run.problems].join(". ")}.` };
  }
  const unstable = comparison.find((c) => c.kind === "result" && c.varies_between_working_runs);
  if (unstable) return { ...base, verdict: "UNSTABLE", summary: `Two identical working runs gave different results: ${unstable.stage} ${unstable.field} was ${unstable.values["working-1"]}, then ${unstable.values["working-2"]}.` };

  const broken = runs.find((r) => r.rule.outcome === "violated");
  if (!broken) return { ...base, verdict: "PASS", summary: "The rule held in all three runs." };
  if (broken.role === "working") return { ...base, verdict: "BASELINE_FAILED", summary: `The working case already breaks the rule: ${broken.rule.message}.` };
  return {
    ...base, verdict: "VIOLATION",
    summary: `Rule broken, first seen at ${broken.rule.observed_at}: ${broken.rule.message}.`,
    violation: { run_id: broken.run_id, observed_at: broken.rule.observed_at!, left: broken.rule.left, right: broken.rule.right, message: broken.rule.message, limit: LIMIT },
  };
}
