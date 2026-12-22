import type { Check, Run, Scalar } from "../contracts/evidence.ts";

const TITLES = {
  PASS: "Rule held in all three runs", VIOLATION: "Rule broken", UNSTABLE: "Working case is not stable",
  BASELINE_FAILED: "Working case already breaks the rule", INCONCLUSIVE: "Not enough evidence",
} as const;
const text = (v: Scalar | undefined) => (v === null || v === undefined ? "missing" : String(v));
const cell = (v: Scalar | undefined) => text(v).replace(/\|/g, "\\|").replace(/\s+/g, " ");
const ruleWord = { held: "held", violated: "BROKEN", not_evaluated: "not checked" } as const;
const left = (c: Check) => `${c.rule.left.stage} ${c.rule.left.field}`;
const right = (c: Check) => `${c.rule.right.stage} ${c.rule.right.field}`;
const linkText = (r: Run) => r.links.map((l) => `${l.from} to ${l.to}: ${l.field} ${l.basis === "exact" ? "matches exactly" : l.basis === "missing" ? "missing" : "DIFFERS"}`).join("; ");

function rows(check: Check): string[][] {
  return [
    ["Run", "Input", "Browser", "Shown total", left(check), right(check), "Rule"],
    ...check.runs.map((r) => [r.run_id, r.label, text(r.browser.outcome), text(r.browser.fields.displayed_total), text(r.rule.left), text(r.rule.right), ruleWord[r.rule.outcome]]),
  ];
}

export function terminalReport(check: Check, folder: string): string {
  if (check.status === "error") return `Mtool could not finish the check\n${check.error}`;
  const table = rows(check);
  const widths = table[0]!.map((_, i) => Math.max(...table.map((r) => r[i]!.length)));
  const lines = table.map((r) => r.map((c, i) => c.padEnd(widths[i]!)).join("  ").trimEnd());
  lines.splice(1, 0, widths.map((w) => "-".repeat(w)).join("  "));
  const out = [`${check.verdict}: ${TITLES[check.verdict!]} (${check.build})`, check.summary, "", ...lines];
  const broken = check.runs.find((r) => r.run_id === check.violation?.run_id);
  if (broken) {
    out.push("", `API response  ${JSON.stringify(broken.api.response_body)}`, `Saved row     ${JSON.stringify(broken.database.readings.at(-1)?.row)}`, `Joined by     ${linkText(broken)}`, check.violation!.limit);
  }
  return [...out, "", `Full evidence: ${folder}`].join("\n");
}

const block = (language: string, value: string) => ["```" + language, value, "```", ""];

export function markdownReport(check: Check): string {
  const out = [`# ${check.verdict}: ${TITLES[check.verdict!]}`, "", check.summary, "", `Rule: ${check.rule.statement}`, "", `Build: ${check.build}. Started: ${check.started_at}.`, ""];
  const broken = check.runs.find((r) => r.run_id === check.violation?.run_id);
  if (broken) {
    out.push(`## Evidence: ${broken.label}`, "", `${broken.api.method} ${broken.api.path} answered ${broken.api.status}:`, "", ...block("json", JSON.stringify(broken.api.response_body, null, 2)),
      `Query with ${JSON.stringify(broken.database.params)}:`, "", ...block("sql", broken.database.sql), "Returned row:", "", ...block("json", JSON.stringify(broken.database.readings.at(-1)?.row, null, 2)),
      `Why these belong together: ${linkText(broken)}.`, "", check.violation!.limit, "");
  }
  const table = rows(check);
  out.push("## Three runs", "", ...table.flatMap((r, i) => [`| ${r.map(cell).join(" | ")} |`, ...(i ? [] : [`|${" --- |".repeat(r.length)}`])]), "");
  if (check.first_raw_difference) {
    const d = check.first_raw_difference;
    out.push("## First raw difference", "", `${d.stage} ${d.field}: ${text(d.working)} in the working case, ${text(d.failing)} in the failing case. The inputs differ, so this alone is not a problem.`, "");
  }
  out.push("## Every captured field", "", "| Stage | Field | working-1 | working-2 | failing | Note |", "| --- | --- | --- | --- | --- | --- |",
    ...check.comparison.map((c) => `| ${c.stage} | ${c.field} | ${cell(c.values["working-1"])} | ${cell(c.values["working-2"])} | ${cell(c.values.failing)} | ${c.kind === "identity" ? "ID shown as a label" : c.varies_between_working_runs ? "varies" : ""} |`), "");
  for (const r of check.runs) {
    out.push(`## ${r.run_id}: raw links and logs`, "", linkText(r) + ".", "", `Raw ID: ${text(r.links[0]?.value)}`, "");
    if (r.database.changed_after_first_reading) out.push("The saved row changed after the first reading.", "");
    out.push(...(r.logs.length ? block("text", r.logs.join("\n")) : ["No log line contains this ID.", ""]), ...r.problems.map((p) => `- ${p}`), ...(r.problems.length ? [""] : []));
  }
  return out.join("\n");
}
