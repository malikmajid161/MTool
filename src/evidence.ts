import type { Run, Scalar } from "../contracts/evidence.ts";

export function emptyRun(run_id: Run["run_id"], role: Run["role"], label: string, inputs: Record<string, Scalar>): Run {
  return {
    run_id, role, label, inputs, expected: {},
    browser: { captured: false, observed_at: null, outcome: null, fields: {}, screenshot: null },
    api: { captured: false, observed_at: null, method: null, path: null, status: null, request_body: null, response_body: null, fields: {} },
    database: { captured: false, sql: "", params: [], readings: [], changed_after_first_reading: false, changed_fields: [], fields: {} },
    links: [], logs: [],
    rule: { outcome: "not_evaluated", left: null, right: null, observed_at: null, message: "" },
    stage_results: [], problems: [],
  };
}
