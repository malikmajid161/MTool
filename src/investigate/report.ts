import type { Investigation } from "../../contracts/investigation.ts";

export function investigationReport(inv: Investigation, folder: string): string {
  if (inv.status === "error") return `The investigation could not finish\n${inv.error}`;
  const out = [`${inv.finding.toUpperCase()}: ${inv.summary}`, "", "Suspects"];
  for (const s of inv.suspects) out.push(`  ${s.status.padEnd(9)} ${s.title}${s.reason ? `. ${s.reason}` : ""}`);
  out.push("", "Experiments");
  for (const e of inv.experiments) out.push(`  ${e.id} ${e.outcome.padEnd(13)} ${e.question}${e.executed ? "" : " (known from the check)"}`);
  if (inv.writes.length) out.push("", "Database writes", ...inv.writes.flatMap((w) => [`  ${w.id} +${w.offset_ms}ms ${w.operation} ${w.table}${w.wrote_wrong_value ? "  <- wrong value written here" : ""}`, ...w.changes.filter((c) => c.after !== null).map((c) => `      ${c.field}: ${c.before ?? "none"} -> ${c.after}`)]));
  for (const c of inv.code) out.push("", `${c.match === "statement" ? "Statement written at" : "Related name at"} ${c.file}:${c.start_line}`, ...c.lines.map((l, i) => { const n = c.first_line + i; return `  ${n >= c.start_line && n <= c.end_line ? ">" : " "} ${String(n).padStart(4)}  ${l}`; }));
  return [...out, "", "Limits", ...inv.limits.map((l) => `- ${l}`), "", `Investigation: ${inv.investigation_id}`, `Full result: ${folder}`].join("\n");
}
