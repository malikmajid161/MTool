import type { HealthReview } from "../../contracts/health.ts";

const VERDICT = { healthy: "Healthy", needs_work: "Works, but needs work", broken: "Something is broken" };
const mark = { problem: "PROBLEM", warning: "WARNING", note: "NOTE" };

export function healthReport(r: HealthReview): string {
  if (r.status === "error") return `# Health review of ${r.project}\n\nThe review could not finish. ${r.error}\n`;
  const out = [`# Health review of ${r.project}`, "", `**${r.verdict ? VERDICT[r.verdict] : "No overall verdict"}.** ${r.summary}`, "", "| Area | Result |", "| --- | --- |", ...r.areas.map((a) => `| ${a.area} | ${a.status === "not_checked" ? "Not checked. " : ""}${a.message.replace(/\|/g, "\\|")} |`)];
  if (r.sourceReceipt) {
    const { read, seen, limited } = r.sourceReceipt;
    out.push("", read.length + " of " + seen + " files read by the source reader." + (limited ? " Inventory stopped at the file limit." : ""));
  }
  if (r.revision) out.push("", "Reviewed commit " + r.revision);
  out.push("", "## What to fix, most important first");
  for (const p of r.problems) {
    out.push("", `### ${p.id}. ${p.title}`, "", `${mark[p.severity]}, ${p.area}${p.place ? `, **${p.place.file}:${p.place.line}**${p.place.certainty === "likely" && p.area !== "opinion" ? " (most likely place)" : ""}` : ""}`);
    if (p.verification) out.push("", "Source verification · " + p.verification.verdict + " · " + p.verification.reason);
    if (p.preview) out.push("", p.preview.status === "ready" ? "Tested starter · " + p.preview.file : p.preview.reason);
    if (p.place) out.push("", "```", ...p.place.lines.map((l, i) => `${p.place!.first_line + i === p.place!.line ? ">" : " "} ${String(p.place!.first_line + i).padStart(4)}  ${l.length > 180 ? `${l.slice(0, 179)}…` : l}`.replace(/```/g, "'''")), "```");
    out.push("", `Why it matters: ${p.why}`, "", `Fix: ${p.fix}`);
    if (p.more_places.length) out.push("", `Also at: ${p.more_places.slice(0, 8).map((x) => `${x.file}:${x.line}`).join(", ")}${p.more_places.length > 8 ? ` and ${p.more_places.length - 8} more` : ""}`);
    if (p.evidence.length) out.push("", "Evidence:", ...p.evidence.slice(0, 3).map((e) => `- \`${e.replace(/`/g, "'").replace(/\s+/g, " ").slice(0, 240)}\``));
  }
  if (!r.problems.length) out.push("", "Nothing was found in the checked areas.");
  out.push("", "## What each expert says", "", "Each role speaks only about findings from the checks. Its questions need a person.");
  let group = "";
  for (const e of r.experts) {
    if (e.group !== group) out.push("", `### ${group = e.group}`, "");
    out.push(`- **${e.role}**: ${e.verdict}${e.problem_ids.length ? ` See ${e.problem_ids.slice(0, 6).join(", ")}${e.problem_ids.length > 6 ? " and more" : ""}.` : ""}${e.questions.length ? ` *Asks:* ${e.questions.join(" ")}` : ""}`);
  }
  return [...out, "", "## AI", "", r.ai.message, "", "## Not checked", "", ...r.limits.map((l) => `- ${l}`), ""].join("\n");
}
