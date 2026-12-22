import type { SiteCheck } from "../../contracts/site.ts";

export function siteReport(check: SiteCheck, folder: string): string {
  if (check.status === "error") return `The website check could not finish\n${check.error}`;
  const out = [check.summary];
  for (const f of check.findings) {
    out.push("", `${f.severity.toUpperCase()}: ${f.title} (${f.page_ids.length} of ${check.counts.pages} pages)`, `  ${f.impact}`, `  Fix: ${f.fix}`, ...f.evidence.slice(0, 3).map((e) => `  - ${e.text}`));
    if (f.occurrences > 3) out.push(`  - and ${f.occurrences - 3} more`);
  }
  for (const flow of check.flows) out.push("", `FLOW ${flow.outcome}: ${flow.name}`, ...flow.steps.map((s) => `  ${s.outcome}: ${s.label}${s.message ? `. ${s.message}` : ""}`));
  return [...out, "", "Not covered:", ...check.limits.map((l) => `- ${l}`), "", `Full result: ${folder}`].join("\n");
}
