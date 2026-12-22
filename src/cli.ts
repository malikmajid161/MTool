import { join } from "node:path";
import type { Check } from "../contracts/evidence.ts";
import { loadManifest, newCheck, OUTPUT, runCheck } from "./check.ts";
import { terminalReport } from "./report.ts";
import { startServer } from "./server.ts";
import { newSiteCheck, runSiteCheck } from "./site/check.ts";
import { siteReport } from "./site/report.ts";
import { parseSiteRequest } from "./site/request.ts";

const [command, argument] = process.argv.slice(2);

async function check(build: string): Promise<Check> {
  const { manifest, hash } = await loadManifest();
  const result = await runCheck(newCheck(manifest, hash, build), manifest, (e) => {
    if (e.type === "progress") console.error(`  ${e.run_id ?? "setup"}: ${e.step}`);
  });
  console.log(`\n${terminalReport(result, join(OUTPUT, result.check_id))}\n`);
  return result;
}

/** Every seeded bug must be found at its own stage, and the fixed build must pass. */
const ACCEPTANCE = [["buggy", "database"], ["buggy-api", "api"], ["buggy-screen", "browser"], ["fixed", null]] as const;

async function acceptance(): Promise<number> {
  const results: [string, boolean][] = [];
  const manifests = new Set<string>();
  for (const [build, stage] of ACCEPTANCE) {
    const c = await check(build);
    manifests.add(c.manifest_sha256);
    const working = c.runs.slice(0, 2);
    const workingPassed = working.length === 2 && working.every((r) => r.stage_results.every((x) => x.outcome === "held"));
    const ok = workingPassed && (stage ? c.verdict === "VIOLATION" && c.violation?.observed_at === stage : c.verdict === "PASS");
    results.push([stage ? `${build}: quantity 1 passes twice, quantity 2 first breaks at ${stage}` : `${build}: all three runs pass`, ok]);
  }
  results.push(["Every build used the same manifest and rules", manifests.size === 1]);
  for (const [name, ok] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  return results.every(([, ok]) => ok) ? 0 : 1;
}

async function site(url: string, flags: string[]): Promise<number> {
  const pages = flags.find((f) => f.startsWith("--pages="));
  const request = parseSiteRequest({ url, allowed: flags.includes("--i-own-this-site"), ...(pages && { max_pages: Number(pages.split("=")[1]) }) });
  const folder = join(OUTPUT, "sites");
  const result = await runSiteCheck(newSiteCheck(request), request, folder, (e) => { if (e.type === "progress") console.error(`  ${e.pages_done}/${e.pages_found} ${e.step}`); });
  console.log(`\n${siteReport(result, join(folder, result.site_check_id))}\n`);
  return result.status === "error" ? 2 : result.counts.problems ? 1 : 0;
}

try {
  if (command === "check" && argument) {
    const { verdict } = await check(argument);
    process.exitCode = verdict === "PASS" ? 0 : verdict === "VIOLATION" ? 1 : 2;
  } else if (command === "acceptance") process.exitCode = await acceptance();
  else if (command === "site" && argument) process.exitCode = await site(argument, process.argv.slice(4));
  else if (command === "serve") {
    const { url } = await startServer(Number(process.env.MTOOL_PORT ?? 4317));
    console.log(`Mtool API is running at ${url}`);
  } else {
    console.error("Usage: mtool check <build> | site <address> --i-own-this-site [--pages=10] | acceptance | serve");
    process.exitCode = 2;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 2;
}
