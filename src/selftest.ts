import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { selfFlows, serveSelf } from "./self.ts";
import { fixPath } from "./selftest-fix.ts";
import { newSiteCheck, runSiteCheck } from "./site/check.ts";
import { siteReport } from "./site/report.ts";
import { parseSiteRequest } from "./site/request.ts";

/** Findings of these kinds mean that something does not work. Others are advice. */
const BROKEN = new Set(["page_error", "broken_link", "failed_request", "flow"]);

const output = await mkdtemp(join(tmpdir(), "mtool-self-"));
const { url, close } = await serveSelf(join(output, "app"));
try {
  const request = parseSiteRequest({ url, allowed: true, max_pages: 10, flows: selfFlows(url) });
  const check = await runSiteCheck(newSiteCheck(request), request, output, (e) => { if (e.type === "progress") console.error(`  ${e.step}`); });
  console.log(`\n${siteReport(check, "deleted after this test")}\n`);
  for (const f of check.flows) console.log(`${f.outcome === "passed" ? "PASS" : "FAIL"}  ${f.name}`);
  const broken = check.findings.filter((f) => BROKEN.has(f.category));
  console.log(broken.length || check.status !== "finished" ? `FAIL  ${broken.map((f) => f.title).join("; ") || check.error}` : "PASS  No page error, broken link or failed request");
  process.exitCode = broken.length || check.status !== "finished" ? 1 : 0;
} finally {
  await close();
  await rm(output, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

console.log("\nThe complete way from a bug to a fix and back, in a copy that is deleted afterwards");
const path = await fixPath({ before: "$4::numeric * $2::int - $4::numeric * $5::int / 100)", after: "$4::numeric * $2::int * (100 - $5::int) / 100)" });
for (const r of path) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `. ${r.detail}`}`);
if (path.some((r) => !r.ok)) process.exitCode = 1;
