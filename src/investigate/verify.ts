import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import type { Investigation, InvestigationEvent, NewProposal, Proposal, RecipeCase, VerificationPhase } from "../../contracts/investigation.ts";
import { openBrowser } from "../capture.ts";
import { PROJECT } from "../project.ts";
import { startEnvironment } from "../environment.ts";
import { RequestError } from "../errors.ts";
import type { Manifest } from "../manifest.ts";
import { describeCase, nearby, outcomeOfAll, runCase, sameInputs, type Inputs } from "./cases.ts";
import { applyChange, copyProject, lineDiff } from "./code.ts";
import { makePlan } from "./apply.ts";
import { save, screenshotUrl } from "./investigate.ts";

/** Checks the change and stores it. Nothing runs yet. */
export async function addProposal(inv: Investigation, manifest: Manifest, change: NewProposal, author: Proposal["author"]): Promise<Proposal> {
  for (const key of ["file", "before", "after", "explanation"] as const) {
    if (typeof change[key] !== "string" || change[key].length > 50_000) throw new RequestError(400, "invalid_change", `"${key}" must be text`);
  }
  let changed: string;
  try { changed = await applyChange(PROJECT, manifest.source, change); } catch (e) { throw new RequestError(400, "invalid_change", (e as Error).message); }
  const original = await readFile(join(PROJECT, change.file), "utf8");
  const proposal: Proposal = {
    id: `p${inv.proposals.length + 1}`, author, file: change.file, before: change.before, after: change.after, explanation: change.explanation,
    diff: lineDiff(change.file, original, changed), status: "waiting", verification: null, plan: null, applied: null,
  };
  inv.proposals.push(proposal);
  return proposal;
}

/** Every input that was seen to fail, and every input that must keep working. */
export function casesOf(inv: Investigation, manifest: Manifest): RecipeCase[] {
  const cases: RecipeCase[] = [];
  const add = (inputs: Inputs, role: RecipeCase["role"]) => {
    if (cases.some((c) => sameInputs(c.inputs, inputs))) return;
    const { label, expected } = describeCase(manifest, inputs);
    cases.push({ label, role, inputs, expected });
  };
  for (const e of inv.experiments) if (e.outcome === "violated") add(e.inputs, "failing");
  for (const e of inv.experiments) if (e.outcome === "held") add(e.inputs, "control");
  return cases;
}

/** Baseline, changed, restored. The change counts only when it alone moves the result, and nothing else breaks. */
export async function verifyProposal(inv: Investigation, proposal: Proposal, manifest: Manifest, output: string, onEvent: (e: InvestigationEvent) => void = () => {}, extra: Inputs[] = []): Promise<void> {
  const step = (text: string) => onEvent({ type: "progress", step: text, at: new Date().toISOString() });
  const cases = casesOf(inv, manifest);
  // The role of an extra input is unknown until the baseline shows it.
  const unknown = new Set<RecipeCase>();
  const failing = cases.find((c) => c.role === "failing");
  for (const inputs of [...extra, ...(manifest.known_cases.length || !failing ? [] : nearby(failing.inputs))]) {
    if (cases.some((c) => sameInputs(c.inputs, inputs))) continue;
    const c: RecipeCase = { ...describeCase(manifest, inputs), role: "control", inputs };
    cases.push(c);
    unknown.add(c);
  }
  const phases: VerificationPhase[] = [];
  if (proposal.applied?.status === "applied") throw new RequestError(409, "already_applied", "This fix is already in your project. Undo it before you test it again");
  proposal.status = "running";
  proposal.plan = null;
  proposal.verification = { phases, verified: false, conclusion: "The verification is running" };
  let browser: Browser | undefined;
  let copy: Awaited<ReturnType<typeof copyProject>> | undefined;
  try {
    const changed = await applyChange(PROJECT, manifest.source, proposal);
    browser = await openBrowser();
    copy = await copyProject(PROJECT, manifest.source);
    const file = join(copy.root, proposal.file);
    const original = await readFile(file, "utf8");
    for (const [phase, text, expected] of [["baseline", original, "violated"], ["changed", changed, "held"], ["restored", original, "violated"]] as const) {
      step(phase === "baseline" ? "Confirming the failure in the copy" : phase === "changed" ? "Running with the change" : "Restoring the original code and running again");
      await writeFile(file, text);
      const result: VerificationPhase = { phase, expected, cases: [], passed: false };
      phases.push(result);
      const env = await startEnvironment(manifest, inv.build, copy.root);
      try {
        for (const [i, c] of cases.entries()) {
          const { run } = await runCase({ browser, env, manifest, folder: join(output, inv.investigation_id), url: screenshotUrl(inv.investigation_id) }, `${proposal.id}-${phase}-${i + 1}`, c.role === "control" ? "working" : "failing", c.inputs);
          const seen = outcomeOfAll(run, inv.rule_id);
          if (phase === "baseline" && unknown.has(c)) {
            // An input that the app refuses says nothing about the change.
            if (seen.outcome === "not_evaluated") continue;
            c.role = seen.outcome === "violated" ? "failing" : "control";
            unknown.delete(c);
          }
          result.cases.push({ label: c.label, role: c.role, inputs: c.inputs, ...seen });
        }
      } finally { await env.stop(); }
      for (const c of unknown) cases.splice(cases.indexOf(c), 1);
      unknown.clear();
      result.passed = result.cases.some((c) => c.role === "failing") && result.cases.every((c) => c.outcome === (c.role === "failing" ? expected : "held"));
      if (!result.passed) break;
    }
    const verified = phases.length === 3 && phases.every((p) => p.passed);
    const last = phases.at(-1)!;
    const odd = last.cases.find((c) => c.outcome !== (c.role === "failing" ? last.expected : "held"));
    const conclusion = verified
      ? `The failure stops with this change and returns without it. Tested with ${cases.length} cases on the ${inv.build} build.`
      : last.phase === "changed"
        ? `The change is not a fix: "${odd?.label}" ${odd?.outcome === "violated" ? "still breaks a rule" : "could not be judged"}. ${odd?.message}.`
        : `Nothing can be concluded: "${odd?.label}" did not behave as before in the ${last.phase} run. ${odd?.message}.`;
    proposal.verification = { phases, verified, conclusion };
    proposal.status = verified ? "verified" : last.phase === "changed" ? "failed" : "invalid";
    if (verified) {
      proposal.plan = makePlan(inv, proposal, original, changed);
      inv.finding = "verified";
      inv.summary = `${inv.trigger?.statement ?? "The failure repeats."} Changing ${proposal.file} removes the failure, and restoring it brings the failure back.`;
      inv.limits = inv.limits.filter((l) => !l.startsWith("The cause is not proven"));
      for (const s of inv.suspects) if (s.status === "supported") s.evidence.push({ kind: "verification", id: proposal.id, text: conclusion });
    }
  } catch (error) {
    // The app may not start with the change. That is a result about the change, not about Mtool.
    proposal.status = phases.at(-1)?.phase === "changed" ? "failed" : "invalid";
    proposal.verification = { phases, verified: false, conclusion: `The run could not finish: ${(error as Error).message}` };
  }
  await browser?.close().catch(() => {});
  await copy?.remove().catch((e: Error) => console.error(`Cleanup failed: ${e.message}`));
  await save(inv, output);
  onEvent({ type: "done", step: proposal.verification.conclusion, at: new Date().toISOString() });
}
