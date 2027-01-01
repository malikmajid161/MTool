import assert from "node:assert/strict";
import { test } from "node:test";
import { toSarif } from "../src/health/sarif.ts";
import type { HealthReview } from "../contracts/health.ts";

test("SARIF output maps known findings to OWASP + CWE and falls back for unknown titles", () => {
  const review: HealthReview = {
    schema_version: 1, review_id: "r1", project: "x", status: "finished", verdict: "needs_work",
    summary: "1 problem", started_at: "2027-01-02T00:00:00Z", finished_at: "2027-01-02T00:00:05Z", areas: [], experts: [], ai: { used: false, model: null, message: "" }, limits: [], error: null,
    problems: [
      { id: "p1", area: "security", severity: "problem", title: "A value is written into the text of a query", why: "w", fix: "f", evidence: [], place: { file: "a.js", line: 3, first_line: 3, lines: [], certainty: "exact" }, more_places: [] } as never,
      { id: "p2", area: "security", severity: "warning", title: "A new rule Mtool has not mapped yet", why: "w", fix: "f", evidence: [], place: { file: "b.js", line: 1, first_line: 1, lines: [], certainty: "exact" }, more_places: [] } as never,
    ],
  };
  const out = toSarif(review) as { runs: { results: { ruleId: string; properties: { owasp?: string; cwe?: string } }[] }[] };
  assert.equal(out.runs[0]!.results[0]!.ruleId, "A03:2021-Injection");
  assert.equal(out.runs[0]!.results[0]!.properties.cwe, "CWE-89");
  assert.equal(out.runs[0]!.results[1]!.ruleId, "mtool.finding");
});
