import {checkBehavior} from './behavior-proof.ts';
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Examination } from "../../contracts/examination.ts";
import { applyChange } from "../investigate/code.ts";
import { workingCopy } from "./run-parts.ts";
import { runOneStep } from "./examine.ts";
import { loadRepair, stillThere } from "./repair.ts";
import { realFolder } from "../project.ts";
import { RequestError } from "../errors.ts";
import { newId } from "../store.ts";

/** Copy the project into a sibling "<name>-mtool-fixes" folder (or -1, -2 … if that is taken), and return the new path. */
async function newFolderCopy(original: string): Promise<string> {
  const { cp } = await import("node:fs/promises"), { existsSync } = await import("node:fs"), { basename, dirname, join } = await import("node:path");
  const parent = dirname(original), base = `${basename(original)}-mtool-fixes`;
  let name = base; for (let i = 1; existsSync(join(parent, name)); i++) name = `${base}-${i}`;
  const to = join(parent, name);
  try { await cp(original, to, { recursive: true }); }
  catch (err) {
    await rm(to, { recursive: true, force: true }).catch(() => {});
    throw new RequestError(409, "no_copy", `Mtool could not make ${to}: ${(err as NodeJS.ErrnoException).code === "EACCES" || (err as NodeJS.ErrnoException).code === "EPERM" ? "it may not write in that folder" : (err as Error).message}. Nothing was changed.`);
  }
  return to;
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 16);

export interface FixChange { step_id: string; problem_id: string; file: string; before: string; after: string }
export interface FixPlan {
  fix_id: string;
  file: string;
  /** The problem this change should remove. */
  problem_id: string;
  step_id: string;
  /** false: the change did not remove the problem, or it broke the step. Do not apply it. */
  verified: boolean;
  /** Problems of the step before and after the change, in a copy. */
  before: number;
  after: number;
  /** New problems that the change caused, if any. */
  caused: string[];
  plan_id: string;
  sha_before: string;
  message: string;
}
export interface AppliedFix { behavior?: import("../../contracts/examination.ts").BehaviorProof; status: "applied" | "rolled_back" | "failed" | "undone"; file: string; message: string; finished_at: string; folder?: string }

async function changedText(root: string, e: Examination, change: FixChange): Promise<{ original: string; changed: string }> {
  const problem = e.problems.find((p) => p.id === change.problem_id);
  if (!problem) throw new RequestError(404, "no_problem", "That problem is not in this examination");
  if (!e.steps.some((s) => s.id === change.step_id)) throw new RequestError(404, "no_step", "That step is not in this examination");
  // applyChange checks the file is a real source file inside the folder, and refuses secrets.
  const original = await readFile(join(root, change.file), "utf8").catch(() => { throw new RequestError(404, "no_file", `${change.file} is not in the project`); });
  const changed = await applyChange(root, ["."], change).catch((err: Error) => { throw new RequestError(400, "bad_change", err.message); });
  return { original, changed };
}

/** Proves a fix in a copy: applies it, runs the step that found the problem, and checks the problem is gone and nothing new broke. Changes nothing in the real folder. */
export async function verifyFix(e: Examination, change: FixChange, output: string): Promise<FixPlan> {
  const root = realFolder(e.folder), { original, changed } = await changedText(root, e, change);
  const problem = e.problems.find((p) => p.id === change.problem_id)!;
  const copy = await workingCopy(root);
  try {
    const before = await runOneStep(copy.root, change.step_id, true);
    if (before.blocked) throw new RequestError(409, "cannot_test", `The step cannot run, so the fix cannot be proven: ${before.blocked}`);
    await writeFile(join(copy.root, change.file), changed);
    const after = await runOneStep(copy.root, change.step_id, true, copy.root);
    if (after.blocked) throw new RequestError(409, "cannot_test", `After the change the step cannot run: ${after.blocked}`);
    const gone = !after.problems.some((p) => p.title === problem.title);
    const caused = after.problems.filter((p) => !before.problems.some((b) => b.title === p.title)).map((p) => p.title);
    const verified = gone && caused.length === 0;
    const plan: FixPlan = {
      fix_id: newId(), file: change.file, problem_id: change.problem_id, step_id: change.step_id, verified,
      before: before.problems.length, after: after.problems.length, caused, plan_id: sha(`${change.file}|${original}|${changed}`), sha_before: sha(original),
      message: verified ? `The change removes "${problem.title}" and breaks nothing else in this step. ${before.problems.length} problems became ${after.problems.length}.`
        : !gone ? `The change does not remove "${problem.title}". Do not apply it.`
        : `The change removes the problem but causes ${caused.length} new one(s): ${caused.slice(0, 3).join("; ")}. Do not apply it.`,
    };
    await mkdir(join(output, e.examination_id), { recursive: true });
    await writeFile(join(output, e.examination_id, `${plan.fix_id}.json`), JSON.stringify({ plan, change, changed }, null, 2));
    return plan;
  } finally { await copy.remove(); }
}

/** Applies a proven fix to the real folder, runs the step there, and puts the original back if the problem is not gone. */
export async function applyFix(e: Examination, fixId: string, planId: string, output: string): Promise<AppliedFix> {
  const root = realFolder(e.folder), saved = await readFile(join(output, e.examination_id, `${fixId}.json`), "utf8").catch(() => { throw new RequestError(404, "no_fix", "That fix was not prepared"); });
  const { plan, change, changed } = JSON.parse(saved) as { plan: FixPlan; change: FixChange; changed: string };
  if (!plan.verified) throw new RequestError(400, "not_verified", "This change was not proven. Prepare a change that passes first.");
  if (planId !== plan.plan_id) throw new RequestError(400, "not_approved", "The approval does not match this plan. Read the plan again.");
  const now = await readFile(join(root, change.file), "utf8").catch(() => null);
  if (now === null || sha(now) !== plan.sha_before) throw new RequestError(409, "file_changed", `${change.file} changed since the plan was made. Prepare it again.`);
  const problem = e.problems.find((p) => p.id === change.problem_id);
  const backup = join(output, e.examination_id, `${fixId}.original`);
  await writeFile(backup, now);
  await writeFile(join(root, change.file), changed);
  const after = await runOneStep(root, change.step_id, true);
  const finished_at = new Date().toISOString();
  if (!after.blocked && problem && !after.problems.some((p) => p.title === problem.title)) {
    const behavior=await checkBehavior(root,change.file,now,changed,e.runs);
    return { status: "applied", file: change.file, behavior, message: behavior.message, finished_at };
  }
  // Put the original back, but only if the file is still the one Mtool wrote.
  const nowAfter = await readFile(join(root, change.file), "utf8").catch(() => null);
  if (nowAfter === changed) { await writeFile(join(root, change.file), now); return { status: "rolled_back", file: change.file, message: after.blocked ? `The step could not run, so the original ${change.file} is back: ${after.blocked}` : `The problem was still there, so the original ${change.file} is back.`, finished_at }; }
  return { status: "failed", file: change.file, message: `${change.file} was edited by something else, so Mtool left it alone. The original is saved as ${fixId}.original.`, finished_at };
}

/** Puts an applyRepair back: deletes the sibling copy if the fix was applied into one, otherwise restores the original file or removes the created file. */
export async function undoRepair(e: Examination, problemId: string, output: string, folder?: string): Promise<AppliedFix> {
  const repair = await loadRepair(output, e, problemId);
  if (!repair) throw new RequestError(404, "no_fix", "No proven fix for that problem");
  const finished_at = new Date().toISOString();
  // A new-folder apply: Mtool just removes the whole copy. The original was never touched.
  if (folder) {
    const original = realFolder(e.folder); const { basename, dirname } = await import("node:path");
    if (dirname(folder) !== dirname(original) || !basename(folder).startsWith(basename(original) + "-mtool-fixes")) {
      throw new RequestError(400, "bad_folder", "Only Mtool-fixes copies next to the project can be undone.");
    }
    await rm(folder, { recursive: true, force: true });
    return { status: "undone", file: repair.file, message: `Removed the copy at ${folder}. The original is untouched.`, finished_at };
  }
  const root = realFolder(e.folder); const creating = repair.before === "" && repair.sha_before === sha("");
  const now = await readFile(join(root, repair.file), "utf8").catch(() => null);
  if (now !== repair.changed) throw new RequestError(409, "file_changed", `${repair.file} was edited after the fix, so Mtool did not touch it.`);
  if (creating) { await rm(join(root, repair.file), { force: true }); return { status: "undone", file: repair.file, message: `Removed ${repair.file}.`, finished_at }; }
  const originalText = await readFile(join(output, e.examination_id, `repair-${problemId}.original`), "utf8").catch(() => { throw new RequestError(409, "not_applied", "This repair was not applied here."); });
  await writeFile(join(root, repair.file), originalText);
  return { status: "undone", file: repair.file, message: `The original ${repair.file} is back.`, finished_at };
}

/** Puts the original file back after an applied fix, unless it was edited since. */
export async function undoFix(e: Examination, fixId: string, output: string): Promise<AppliedFix> {
  const root = realFolder(e.folder), base = join(output, e.examination_id, `${fixId}.json`), saved = await readFile(base, "utf8").catch(() => { throw new RequestError(404, "no_fix", "That fix was not prepared"); });
  const { change, changed } = JSON.parse(saved) as { change: FixChange; changed: string };
  const original = await readFile(join(output, e.examination_id, `${fixId}.original`), "utf8").catch(() => { throw new RequestError(409, "not_applied", "This fix is not applied"); });
  const now = await readFile(join(root, change.file), "utf8").catch(() => null);
  if (now !== changed) throw new RequestError(409, "file_changed", `${change.file} was edited after the fix, so Mtool did not touch it.`);
  await writeFile(join(root, change.file), original);
  return { status: "undone", file: change.file, message: `The original ${change.file} is back.`, finished_at: new Date().toISOString() };
}

/** Applies a repair proven during the examination, retests the step in the folder, and rolls back if the problem stays. */
export async function applyRepair(e: Examination, problemId: string, planId: string, output: string, intoNewFolder = false): Promise<AppliedFix> {
  const original = realFolder(e.folder), repair = await loadRepair(output, e, problemId);
  if (!repair) throw new RequestError(404, "no_fix", "No proven fix for that problem");
  if (planId !== repair.plan_id) throw new RequestError(400, "not_approved", "The approval does not match this plan");
  const problem = e.problems.find((p) => p.id === problemId);
  const creating = repair.before === "" && repair.sha_before === sha("");
  // A new folder keeps the original untouched. Mtool copies the whole project into "<name>-mtool-fixes" (or -1, -2 … if that exists), applies the change there and re-runs the check in the copy.
  const root = intoNewFolder ? await newFolderCopy(original) : original;
  const now = await readFile(join(root, repair.file), "utf8").catch(() => null);
  if (creating) { if (now !== null) throw new RequestError(409, "file_exists", `${repair.file} now exists. Examine the folder again.`); }
  else if (now === null || sha(now) !== repair.sha_before) throw new RequestError(409, "file_changed", `${repair.file} changed since the fix was prepared. Examine the folder again.`);
  await mkdir(join(output, e.examination_id), { recursive: true });
  if (!creating) await writeFile(join(output, e.examination_id, `repair-${problemId}.original`), now!);
  if (creating) await mkdir(join(root, repair.file, ".."), { recursive: true });
  await writeFile(join(root, repair.file), repair.changed);
  const after = await runOneStep(root, repair.step_id, true);
  const finished_at = new Date().toISOString();
  if (!after.blocked && problem && !stillThere(after.problems, problem.title, repair.own_file && repair.file)) {
    const behavior=await checkBehavior(root,repair.file,now,repair.changed,e.runs);
    const elsewhere = repair.own_file ? new Set(after.problems.filter(p=>p.title===problem.title && p.place).map(p=>p.place!.file)).size : 0;
    if(elsewhere) behavior.message += ' The source finding is gone from this file. '+elsewhere+(elsewhere===1?' more file has':' more files have')+' the same problem.';
    return { status: "applied", file:repair.file, behavior, message:behavior.message, finished_at:new Date().toISOString(), ...(intoNewFolder && { folder:root }) };
  }
  const back = await readFile(join(root, repair.file), "utf8").catch(() => null);
  if (back === repair.changed) { if (intoNewFolder) { await rm(root, { recursive: true, force: true }); } else if (creating) await rm(join(root, repair.file), { force: true }); else await writeFile(join(root, repair.file), now!); return { status: "rolled_back", file: repair.file, message: after.blocked ? `The step could not run, so ${creating ? `${repair.file} was removed` : `the original ${repair.file} is back`}: ${after.blocked}` : `The problem was still there, so ${creating ? `${repair.file} was removed` : `the original ${repair.file} is back`}.`, finished_at }; }
  return { status: "failed", file: repair.file, message: `${repair.file} was edited by something else, so Mtool left it alone.`, finished_at };
}
