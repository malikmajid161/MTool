import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import type { Check, ProgressEvent, RunId } from "../contracts/evidence.ts";
import { analyze } from "./analyze.ts";
import { captureRun, openBrowser } from "./capture.ts";
import { startEnvironment, type Environment } from "./environment.ts";
import { MANIFEST, OUTPUT, PROJECT } from "./project.ts";
import { newId } from "./store.ts";
import { hashManifest, parseManifest, toRule, type Manifest } from "./manifest.ts";
import { markdownReport } from "./report.ts";


export async function loadManifest(): Promise<{ manifest: Manifest; hash: string }> {
  const text = await readFile(join(PROJECT, MANIFEST), "utf8").catch((e: NodeJS.ErrnoException) => {
    throw e.code === "ENOENT" ? new Error(`${PROJECT} has no ${MANIFEST}. Create it with: npm run init -- "${PROJECT}"`) : e;
  });
  return { manifest: parseManifest(text), hash: hashManifest(text) };
}

export function newCheck(manifest: Manifest, hash: string, build: string): Check {
  if (!manifest.builds.some((b) => b.id === build)) throw new Error(`Unknown build "${build}". Known builds: ${manifest.builds.map((b) => b.id).join(", ")}`);
  const started_at = new Date().toISOString();
  return {
    schema_version: 1, check_id: newId(),
    build, status: "running", started_at, finished_at: null, manifest_sha256: hash, rule: toRule(manifest.stage_rules, manifest.primary_rule), stage_rules: manifest.stage_rules,
    verdict: null, summary: "Check is running", runs: [], comparison: [], first_raw_difference: null, violation: null, error: null,
  };
}

const cleanups = new Set<() => Promise<void>>();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void Promise.allSettled([...cleanups].map((c) => c())).then(() => process.exit(130)));
}

/** Runs the working case twice and the failing case once. Never throws: a failure is stored in check.error. */
export async function runCheck(check: Check, manifest: Manifest, onProgress: (e: ProgressEvent) => void = () => {}): Promise<Check> {
  const folder = join(OUTPUT, check.check_id);
  const report = (run_id: RunId | null, step: string) => onProgress({ type: "progress", run_id, step, at: new Date().toISOString() });
  let env: Environment | undefined;
  let browser: Browser | undefined;
  let result: Partial<Check>;
  const cleanup = async () => { await browser?.close().catch(() => {}); await env?.stop(); };
  cleanups.add(cleanup);
  try {
    await mkdir(folder, { recursive: true });
    report(null, "Starting PostgreSQL and the app");
    env = await startEnvironment(manifest, check.build, PROJECT);
    browser = await openBrowser();
    const working = manifest.cases.find((c) => c.role === "working")!;
    const failing = manifest.cases.find((c) => c.role === "failing")!;
    for (const [runId, testCase] of [["working-1", working], ["working-2", working], ["failing", failing]] as const) {
      check.runs.push(await captureRun({
        browser, env, manifest, runId, testCase,
        screenshotFile: join(folder, `${runId}.png`), screenshotUrl: `/api/checks/${check.check_id}/screenshots/${runId}`,
        onStep: (step) => report(runId, step),
      }));
    }
    report(null, "Comparing the runs");
    result = { ...analyze(check.runs, manifest.stage_rules, manifest.primary_rule, manifest.kinds, manifest.link_field), status: "finished" };
  } catch (error) {
    result = { status: "error", verdict: null, summary: "Mtool could not finish the check", error: (error as Error).message };
  }
  await cleanup().catch((e: Error) => console.error(`Cleanup failed: ${e.message}`));
  cleanups.delete(cleanup);
  // The check stays "running" until everything is closed and saved. After that, the next job can start at once.
  const final: Check = { ...check, ...result, finished_at: new Date().toISOString() };
  try {
    await writeFile(join(folder, "evidence.json"), JSON.stringify(final, null, 2));
    if (final.status === "finished") await writeFile(join(folder, "report.md"), markdownReport(final));
  } catch (error) {
    Object.assign(final, { status: "error", verdict: null, summary: "Mtool could not save the check", error: (error as Error).message });
  }
  Object.assign(check, final);
  onProgress({ type: "done", run_id: null, step: final.summary, at: final.finished_at! });
  return check;
}
