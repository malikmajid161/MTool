import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SiteStep } from "../contracts/site.ts";
import { HOME } from "./project.ts";
import { startServer } from "./server.ts";
import { newSiteCheck, runSiteCheck } from "./site/check.ts";
import { siteReport } from "./site/report.ts";
import { parseSiteRequest } from "./site/request.ts";

/** Mtool uses its own interface like a person. Each expected text is new after the click before it. */
const flows = (url: string): { name: string; steps: SiteStep[] }[] => [
  { name: "Find a bug", steps: [
    { action: "goto", target: "/?trace" }, { action: "fill", target: "Build", value: "Bug in the saved total" }, { action: "click", target: "Run check" }, { action: "expect_text", target: "Rule broken, first seen at Database" }] },
  { name: "See that a fixed build passes", steps: [
    { action: "goto", target: "/?trace" }, { action: "fill", target: "Build", value: "Fixed build" }, { action: "click", target: "Run check" }, { action: "expect_text", target: "Every rule held" }] },
  { name: "Test a website", steps: [
    { action: "goto", target: "/?site" }, { action: "fill", target: "Website address", value: url }, { action: "click", target: "I own this site" }, { action: "click", target: "Start check" }, { action: "expect_text", target: "pages checked" }] },
];
/** Findings of these kinds mean that something does not work. Others are advice. */
const BROKEN = new Set(["page_error", "broken_link", "failed_request", "flow"]);

if (!existsSync(join(HOME, "ui", "dist", "index.html"))) throw new Error('The interface is not built. Run "npm start" once first');
const output = await mkdtemp(join(tmpdir(), "mtool-self-"));
const { url, close } = await startServer(0, { output: join(output, "app") });
try {
  const request = parseSiteRequest({ url, allowed: true, max_pages: 10, flows: flows(url) });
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
