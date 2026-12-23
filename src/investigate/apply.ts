import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FixPlan, Investigation, InvestigationEvent, Proposal, VerificationPhase } from "../../contracts/investigation.ts";
import { openBrowser } from "../capture.ts";
import { PROJECT } from "../project.ts";
import { startEnvironment } from "../environment.ts";
import { RequestError } from "../errors.ts";
import type { Manifest } from "../manifest.ts";
import { outcomeOfAll, runCase } from "./cases.ts";
import { applyChange } from "./code.ts";
import { fixReport } from "./fix-report.ts";
import { save, screenshotUrl } from "./investigate.ts";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const caseText = (n: number, what: string) => `${n} ${what} case${n === 1 ? "" : "s"}`;

/** Describes exactly what an approval allows. The ID changes when the file or the change does. */
export function makePlan(inv: Investigation, p: Proposal, original: string, changed: string): FixPlan {
  const cases = p.verification!.phases.find((x) => x.phase === "changed")!.cases;
  const failing = cases.filter((c) => c.role === "failing"), controls = cases.filter((c) => c.role === "control");
  const sha_before = sha(original), sha_after = sha(changed);
  const lines = p.diff.split("\n").slice(3);
  return {
    plan_id: sha([inv.investigation_id, p.id, p.file, sha_before, sha_after].join("\n")).slice(0, 16),
    file: p.file, lines_added: lines.filter((l) => l.startsWith("+")).length, lines_removed: lines.filter((l) => l.startsWith("-")).length, sha_before, sha_after,
    steps: [
      `Keep a copy of ${p.file}`,
      `Change ${p.file} as shown in the diff. No other file changes`,
      `Start the app from your project and run ${caseText(failing.length, "failing")} and ${caseText(controls.length, "working")} again`,
      "If any case fails, put the original file back",
      "Write a report with the results",
    ],
    tested: cases.map((c) => c.label),
    not_tested: [`Inputs other than the ${cases.length} listed`, "Parts of the app that this flow does not use", "Your deployed app and its real database. The tests use a temporary database"],
  };
}

/** Replaces the file in one step, so that a crash cannot leave half of it. */
async function replaceFile(path: string, text: string): Promise<void> {
  const temporary = join(dirname(path), `.mtool-${process.pid}-${Date.now()}.tmp`);
  try {
    await writeFile(temporary, text, { flag: "wx", mode: (await stat(path)).mode });
    await rename(temporary, path);
  } catch (error) { await rm(temporary, { force: true }); throw error; }
}

const backupPath = (output: string, inv: Investigation, p: Proposal) => join(output, inv.investigation_id, `${p.id}-original.txt`);

/** Puts the original back only when the file is still exactly what Mtool wrote. */
async function restore(root: string, output: string, inv: Investigation, p: Proposal): Promise<boolean> {
  const path = join(root, p.file);
  const now = sha(await readFile(path, "utf8"));
  if (now === p.plan!.sha_before) return true;
  if (now !== p.plan!.sha_after) return false;
  const original = await readFile(backupPath(output, inv, p), "utf8");
  if (sha(original) !== p.plan!.sha_before) throw new Error("The saved copy of the original file is damaged");
  await replaceFile(path, original);
  return true;
}

/** Refuses anything that the developer did not see and approve. Changes nothing. */
export async function assertApproved(inv: Investigation, p: Proposal, manifest: Manifest, planId: unknown, root = PROJECT): Promise<void> {
  if (p.status !== "verified" || !p.plan) throw new RequestError(400, "not_verified", "Only a change that passed its tests can be applied. Test it first");
  if (p.applied?.status === "applied") throw new RequestError(409, "already_applied", "This fix is already in your project");
  if (planId !== p.plan.plan_id) throw new RequestError(400, "not_approved", "The approval does not belong to this plan. Read the plan again and approve it");
  const now = await readFile(join(root, p.file), "utf8").catch(() => null);
  if (now === null || sha(now) !== p.plan.sha_before) throw new RequestError(409, "file_changed", `${p.file} changed after the test. Test the change again`);
  const changed = await applyChange(root, manifest.source, p).catch((e: Error) => { throw new RequestError(409, "file_changed", e.message); });
  if (sha(changed) !== p.plan.sha_after) throw new RequestError(409, "file_changed", "The change no longer gives the tested result. Test it again");
}

export type RunCases = (inv: Investigation, p: Proposal, manifest: Manifest, output: string, root: string) => Promise<VerificationPhase>;

/** Runs the tested cases against the project itself, not a copy. */
const runInProject: RunCases = async (inv, p, manifest, output, root) => {
  const phase: VerificationPhase = { phase: "applied", expected: "held", cases: [], passed: false };
  const browser = await openBrowser();
  try {
    const env = await startEnvironment(manifest, inv.build, root);
    try {
      for (const [i, c] of p.verification!.phases.find((x) => x.phase === "changed")!.cases.entries()) {
        const { run } = await runCase({ browser, env, manifest, folder: join(output, inv.investigation_id), url: screenshotUrl(inv.investigation_id) }, `${p.id}-applied-${i + 1}`, c.role === "control" ? "working" : "failing", c.inputs);
        phase.cases.push({ label: c.label, role: c.role, inputs: c.inputs, ...outcomeOfAll(run, inv.rule_id) });
      }
    } finally { await env.stop(); }
  } finally { await browser.close(); }
  phase.passed = phase.cases.length > 0 && phase.cases.every((c) => c.outcome === "held");
  return phase;
};

/** Writes an approved and tested change to the project, tests it there, and takes it back when a test fails. */
export async function applyFix(inv: Investigation, p: Proposal, manifest: Manifest, output: string, planId: unknown, onEvent: (e: InvestigationEvent) => void = () => {}, options: { root?: string; runCases?: RunCases } = {}): Promise<void> {
  const { root = PROJECT, runCases = runInProject } = options;
  const step = (text: string) => onEvent({ type: "progress", step: text, at: new Date().toISOString() });
  await assertApproved(inv, p, manifest, planId, root);
  const path = join(root, p.file);
  const applied = p.applied = { status: "applying", approved_plan: p.plan!.plan_id, approved_at: new Date().toISOString(), finished_at: null, check: null, message: "The fix is being applied" } as NonNullable<Proposal["applied"]>;
  let problem = "";
  try {
    step(`Keeping a copy of ${p.file}`);
    await mkdir(join(output, inv.investigation_id), { recursive: true });
    await writeFile(backupPath(output, inv, p), await readFile(path, "utf8"));
    // Saved before the file changes, so that an interruption can be undone later.
    await save(inv, output);
    const changed = await applyChange(root, manifest.source, p);
    if (sha(changed) !== p.plan!.sha_after) throw new Error(`${p.file} changed a moment ago`);
    step(`Changing ${p.file}`);
    await replaceFile(path, changed);
    step("Testing the fix in your project");
    applied.check = await runCases(inv, p, manifest, output, root);
    const odd = applied.check.cases.find((c) => c.outcome !== "held");
    if (!applied.check.passed) problem = odd ? `"${odd.label}" ${odd.outcome === "violated" ? "breaks a rule" : "could not be judged"}. ${odd.message}` : "No case ran";
  } catch (error) { problem = (error as Error).message; }

  if (!problem) {
    applied.status = "applied";
    applied.message = `The fix is in ${p.file}. All ${applied.check!.cases.length} cases passed in your project.`;
  } else {
    const back = await restore(root, output, inv, p).catch(() => false);
    applied.status = back ? "rolled_back" : "failed";
    applied.message = back ? `The original file is back because the fix did not pass in your project. ${problem}.` : `${problem}. ${p.file} could not be restored automatically. The original is saved as ${p.id}-original.txt with this investigation.`;
  }
  applied.finished_at = new Date().toISOString();
  await writeFile(join(output, inv.investigation_id, `${p.id}-report.md`), fixReport(inv, p));
  await save(inv, output);
  onEvent({ type: "done", step: applied.message, at: applied.finished_at });
}

/** Takes an applied fix out again. Later edits by the developer are never overwritten. */
export async function undoFix(inv: Investigation, p: Proposal, output: string, root = PROJECT): Promise<void> {
  if (!p.applied || !["applied", "interrupted", "failed"].includes(p.applied.status)) throw new RequestError(400, "not_applied", "This fix is not in your project");
  if (!(await restore(root, output, inv, p))) throw new RequestError(409, "file_changed", `${p.file} was edited after the fix, so Mtool did not touch it. The original is saved as ${p.id}-original.txt with this investigation`);
  Object.assign(p.applied, { status: "undone", finished_at: new Date().toISOString(), message: `The original ${p.file} is back.` });
  await writeFile(join(output, inv.investigation_id, `${p.id}-report.md`), fixReport(inv, p));
  await save(inv, output);
}
