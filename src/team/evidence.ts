import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Investigation } from "../../contracts/investigation.ts";
import { PROJECT } from "../project.ts";

const MAX_FILE = 12_000;

/** What the agents may know: observations with their IDs, and the source files that the engine located. */
export async function describeEvidence(inv: Investigation) {
  const files = [...new Set(inv.code.map((c) => c.file))].slice(0, 4);
  return {
    rule: inv.rule_statement, first_seen_at: inv.observed_at, trigger: inv.trigger?.statement ?? null,
    suspects: inv.suspects.map((s) => ({ title: s.title, status: s.status, reason: s.reason })),
    experiments: inv.experiments.map((e) => ({ id: e.id, inputs: e.inputs, outcome: e.outcome, message: e.message })),
    writes: inv.writes.map((w) => ({ id: w.id, operation: w.operation, table: w.table, statement: w.statement, changes: w.changes, wrote_wrong_value: w.wrote_wrong_value })),
    located_code: inv.code.map((c) => ({ id: c.id, file: c.file, lines: [c.start_line, c.end_line], match: c.match })),
    files: await Promise.all(files.map(async (file) => ({ file, text: (await readFile(join(PROJECT, file), "utf8")).slice(0, MAX_FILE) }))),
  };
}

export const knownIds = (inv: Investigation) => new Set([...inv.experiments, ...inv.writes, ...inv.code, ...inv.proposals].map((x) => x.id));
