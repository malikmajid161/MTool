import type { Investigation, Proposal } from "../../contracts/investigation.ts";

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\s+/g, " ");
const PHASE = { baseline: "Before the change", changed: "With the change, in a copy", restored: "Change removed again, in a copy", applied: "In your project" } as const;

/** Record of what was wrong, what was approved, what changed and how it was tested. */
export function fixReport(inv: Investigation, p: Proposal): string {
  const phases = [...(p.verification?.phases ?? []), ...(p.applied?.check ? [p.applied.check] : [])];
  const labels = [...new Set(phases.flatMap((x) => x.cases.map((c) => c.label)))];
  const result = { held: "passed", violated: "**failed**", not_evaluated: "not judged" };
  const fence = "`".repeat(Math.max(3, ...[...p.diff.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return [
    `# Fix report: ${p.file}`, "",
    `**Result:** ${p.applied?.message ?? "Not applied"}`, "",
    "## Problem", "", inv.rule_statement, "", inv.trigger?.statement ?? inv.summary, "", `First seen at: ${inv.observed_at}`, "",
    "## Change", "", p.explanation, "", `Proposed by: ${p.author === "ai" ? "AI" : "developer"}`, "", `${fence}diff`, p.diff.trimEnd(), fence, "",
    "## Tests", "",
    `| Case | ${phases.map((x) => PHASE[x.phase]).join(" | ")} |`, `|---|${phases.map(() => "---|").join("")}`,
    ...labels.map((l) => `| ${cell(l)} | ${phases.map((x) => { const c = x.cases.find((y) => y.label === l); return c ? result[c.outcome] : "not run"; }).join(" | ")} |`), "",
    "A failure is expected before the change and after it is removed. That shows that this change makes the difference.", "",
    "## Approval", "", `Plan ${p.applied?.approved_plan ?? "none"}, approved ${p.applied?.approved_at ?? "never"}`, "",
    `File before: \`${p.plan?.sha_before}\``, "", `File after: \`${p.plan?.sha_after}\``, "",
    "## Not tested", "", ...(p.plan?.not_tested ?? []).map((x) => `- ${x}`), "",
    `Evidence: investigation ${inv.investigation_id}, ${p.id}`, "",
  ].join("\n");
}
