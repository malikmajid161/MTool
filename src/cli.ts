import { join } from "node:path";
import type { Check } from "../contracts/evidence.ts";
import { loadManifest, newCheck, OUTPUT, runCheck } from "./check.ts";
import { terminalReport } from "./report.ts";
import { startServer } from "./server.ts";

const [command, argument] = process.argv.slice(2);

async function check(build: string): Promise<Check> {
  const { manifest, hash } = await loadManifest();
  const result = await runCheck(newCheck(manifest, hash, build), manifest, (e) => {
    if (e.type === "progress") console.error(`  ${e.run_id ?? "setup"}: ${e.step}`);
  });
  console.log(`\n${terminalReport(result, join(OUTPUT, result.check_id))}\n`);
  return result;
}

async function acceptance(): Promise<number> {
  const buggy = await check("buggy");
  const fixed = await check("fixed");
  const outcomes = (c: Check) => c.runs.map((r) => r.rule.outcome).join();
  const tests: [string, boolean][] = [
    ["Buggy build: quantity 1 passes twice, quantity 2 breaks the rule", outcomes(buggy) === "held,held,violated"],
    ["Buggy build: violation is first seen at the database", buggy.verdict === "VIOLATION" && buggy.violation?.observed_at === "database"],
    ["Fixed build: all three runs pass", fixed.verdict === "PASS" && outcomes(fixed) === "held,held,held"],
    ["Both builds used the same manifest and rule", buggy.manifest_sha256 === fixed.manifest_sha256],
  ];
  for (const [name, ok] of tests) console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  return tests.every(([, ok]) => ok) ? 0 : 1;
}

try {
  if (command === "check" && argument) {
    const { verdict } = await check(argument);
    process.exitCode = verdict === "PASS" ? 0 : verdict === "VIOLATION" ? 1 : 2;
  } else if (command === "acceptance") process.exitCode = await acceptance();
  else if (command === "serve") {
    const { url } = await startServer(Number(process.env.MTOOL_PORT ?? 4317));
    console.log(`Mtool API is running at ${url}`);
  } else {
    console.error("Usage: mtool check <build> | acceptance | serve");
    process.exitCode = 2;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 2;
}
