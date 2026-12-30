import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { FixPreview, HealthProblem } from "../../contracts/health.ts";
import type { Examination, ExaminedProblem } from "../../contracts/examination.ts";
import { askJson, type Budget } from "../team/client.ts";
import { applyChange, lineDiff } from "../investigate/code.ts";
import { realFolder } from "../project.ts";
import { workingCopy } from "./run-parts.ts";
import { runOneStep } from "./examine.ts";
import { readSource } from "../health/source.ts";
import { CODE_FIXES, codeFix } from "./code-repair.ts";
import type { Found } from "../health/tools.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 16);
export interface StoredRepair { plan_id: string; problem_id: string; step_id: string; file: string; before: string; after: string; changed: string; sha_before: string; /** The finding can stand in several files. This change is about its own file only. */ own_file?: true }
const repairPath = (output: string, e: Examination, id: string) => join(output, e.examination_id, `repair-${id}.json`);

/** A problem Mtool could fix: it has a place and comes from a step that runs, so a fix can be proven. */
export const fixable = (p: ExaminedProblem) => !!p.place && p.proof === "ran" && ["security", "reliability", "tests", "types", "interface"].includes(p.area);

const SYSTEM = "You fix one bug. You get the problem and several files of the project. Choose the ONE file to change \u2014 for a failing test the fix is usually in the code under test, not the test. Answer as JSON {\"file\": string, \"before\": string, \"after\": string}: `file` is one of the given paths, `before` is an exact substring of that file to replace, `after` is the replacement. Keep `before` small but unique. Change only what the problem needs. If you cannot fix it safely, answer {\"file\": \"\", \"before\": \"\", \"after\": \"\"}.";

/** The place file plus a few source files it refers to, so the model can fix the code under test, not the test. */
async function relevantFiles(root: string, problem: ExaminedProblem): Promise<{ file: string; code: string }[]> {
  const all = await readSource(root), place = all.find((f) => f.file === problem.place!.file);
  if (!place) return [];
  const picked = new Map<string, string>([[place.file, place.text]]);
  const refs = [...place.text.matchAll(/(?:from\s+|import\s*\(?\s*|require\(\s*)["']([^"']+)["']|["']([^"']+\.(?:js|ts|jsx|tsx|py))["']/g)].map((m) => (m[1] ?? m[2])!);
  for (const ref of refs) { const base = ref.split("/").pop()!.replace(/\.[^.]+$/, ""); for (const f of all) if (!picked.has(f.file) && f.file !== place.file && new RegExp(`/${base}\\.[cm]?[jt]sx?$|^${base}\\.[cm]?[jt]sx?$|/${base}\\.py$`).test(f.file) && f.text.length < 20_000) picked.set(f.file, f.text); }
  return [...picked].slice(0, 5).map(([file, code]) => ({ file, code }));
}

async function propose(root: string, problem: ExaminedProblem, budget: Budget, signal: AbortSignal): Promise<{ file: string; before: string; after: string } | null> {
  const files = await relevantFiles(root, problem);
  if (!files.length || files.reduce((n, f) => n + f.code.length, 0) > 80_000) return null;
  return askJson(SYSTEM, { problem: problem.title, why: problem.why, fix: problem.fix, failed_at: `${problem.place!.file}:${problem.place!.line}`, evidence: problem.evidence.slice(0, 3), files }, budget, signal, (a) => {
    const file = typeof a.file === "string" ? a.file : "", before = typeof a.before === "string" ? a.before : "", after = typeof a.after === "string" ? a.after : "";
    const chosen = files.find((f) => f.file === file);
    return file && before && after && before !== after && chosen?.code.includes(before) ? { file, before, after } : null;
  }).catch(() => null);
}

/** For each fixable problem, asks the model for a change and proves it by re-running the step in a copy. Attaches only proven fixes. */
export async function generateRepairs(e: Examination, output: string, budget: Budget, signal: AbortSignal, say: (t: string) => void): Promise<void> {
  const root = realFolder(e.folder), targets = e.problems.filter(fixable).slice(0, 6);
  for (const problem of targets) {
    if (signal.aborted || budget.calls >= budget.max_calls) break;
    const stepId = e.steps.find((s) => s.status !== "skipped" && s.status !== "blocked" && problemBelongs(problem, s.id))?.id;
    if (!stepId) continue;
    say(`Trying to fix: ${problem.title}`);
    const change = await propose(root, problem, budget, signal);
    if (!change) continue;
    const copy = await workingCopy(root);
    try {
      const before = await runOneStep(copy.root, stepId, true);
      if (before.blocked) continue;
      const original = await readFile(join(copy.root, change.file), "utf8");
      let changed: string;
      try { changed = await applyChange(copy.root, ["."], change); } catch { continue; }
      await writeFile(join(copy.root, change.file), changed);
      const after = await runOneStep(copy.root, stepId, true, copy.root);
      if (after.blocked) continue;
      const gone = !after.problems.some((p) => p.title === problem.title), caused = after.problems.filter((p) => !before.problems.some((b) => b.title === p.title));
      if (!gone || caused.length) continue;
      const plan_id = sha(`${change.file}|${original}|${changed}`);
      const stored: StoredRepair = { plan_id, problem_id: problem.id, step_id: stepId, file: change.file, before: change.before, after: change.after, changed, sha_before: sha(original) };
      await mkdir(join(output, e.examination_id), { recursive: true });
      await writeFile(repairPath(output, e, problem.id), JSON.stringify(stored));
      problem.repair = { verified: true, plan_id, diff: lineDiff(change.file, change.before, change.after), retest: `Mtool will run "${e.steps.find((s) => s.id === stepId)?.name ?? stepId}" again and confirm the problem is gone.` };
    } finally { await copy.remove(); }
  }
}
/**
 * Deterministic create-only repairs — no model, no key. For a missing README, changelog or CI workflow,
 * Mtool writes a sensible starter file, proves in a copy that the finding goes away, and attaches it as a
 * repair the user approves. These are the user's own examples: the tool does the work, the user just reviews.
 */
const STARTERS: { title: string; file: string; needs?: (root: string) => boolean; content: (name: string) => string }[] = [
  { title: "The project has no README", file: "README.md", content: (name) => `# ${name}\n\nWhat this project does, who it is for, and what it does not do.\n\n## Getting started\n\n\`\`\`\n# install and run\n\`\`\`\n\n## Development\n\nHow to run the tests and build.\n` },
  { title: "There is no list of changes", file: "CHANGELOG.md", content: () => `# Changelog\n\nAll notable changes to this project are recorded here. The format follows Keep a Changelog.\n\n## [Unreleased]\n\n### Added\n- First entry.\n` },
  // CI is created only for a known stack — never guess a build command for an unknown one.
  { title: "No tests run when code is pushed", file: ".github/workflows/ci.yml", needs: (root) => existsSync(join(root, "package.json")), content: () => `name: CI\non:\n  push:\n  pull_request:\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n      - run: npm ci\n      - run: npm test --if-present\n      - run: npm run build --if-present\n` },
];


/** Whether a finding is still there after a change: in the changed file, or anywhere. */
export const stillThere = (problems: Found[], title: string, file?: string) => problems.some((p) => p.title === title && (!file || p.place?.file === file || p.more_places.some((x) => x.file === file)));

interface Proven { file: string; original: string; changed: string; diff: string; checked: string; step_id: string }
/** Changes the file of a finding in a copy and runs the check again there. Returns the reason when anything is in doubt. */
export async function proveCodeFix(root: string, problem: HealthProblem, runTests = false): Promise<Proven | { reason: string }> {
  if (!Object.hasOwn(CODE_FIXES, problem.title) || !problem.place) return codeFix(problem.title, problem.place?.file ?? "", []) as { reason: string };
  const step_id = CODE_FIXES[problem.title]!, file = problem.place.file, copy = await workingCopy(root);
  try {
    const files = await readSource(copy.root), fix = codeFix(problem.title, file, files);
    if ("reason" in fix) return fix;
    const original = files.find((f) => f.file === file)!.text, name = (p: Found) => `${p.title}|${p.place?.file ?? ""}`;
    if (await readFile(join(root, file), "utf8") !== original) return { reason: `${file} could not be copied exactly, so the change could not be tested.` };
    const before = await runOneStep(copy.root, step_id, false, copy.root), tests = runTests ? await runOneStep(copy.root, "tests", true, copy.root) : null;
    await writeFile(join(copy.root, file), fix.changed);
    const after = await runOneStep(copy.root, step_id, false, copy.root);
    if (before.blocked || after.blocked) return { reason: "The check could not run in a copy, so the change is not proven." };
    if (stillThere(after.problems, problem.title, file)) return { reason: `Mtool tried a change in a copy, but the check still found the problem in ${file}. The change was thrown away.` };
    if (after.problems.some((p) => !before.problems.some((b) => name(b) === name(p)))) return { reason: "Mtool tried a change in a copy, but it caused another finding. The change was thrown away." };
    let ran = "Your project's tests did not run, so test the behaviour before you release.";
    if (tests && !tests.blocked) {
      const again = await runOneStep(copy.root, "tests", true, copy.root);
      if (again.blocked || again.problems.some((p) => !tests.problems.some((b) => name(b) === name(p)))) return { reason: "Mtool tried a change in a copy, but the project's tests failed after it. The change was thrown away." };
      ran = tests.problems.length ? "The project's tests failed before and after, with no new failure." : "The project's own tests pass before and after.";
    }
    return { file, original, changed: fix.changed, diff: fix.diff, step_id, checked: `In a copy, ${file} was changed, parsed, and checked again. The finding is gone from this file and no new one appeared. ${ran}` };
  } finally { await copy.remove(); }
}

/** Repairs of existing code that follow from its syntax. Only a change that passed in a copy is attached. */
export async function codeRepairs(e: Examination, output: string, signal?: AbortSignal): Promise<void> {
  const root = realFolder(e.folder), runTests = e.runs && e.steps.some((s) => s.id === "tests" && s.status === "done");
  for (const problem of e.problems) {
    if (signal?.aborted) return;
    if (problem.repair || !problem.place || !Object.hasOwn(CODE_FIXES, problem.title) || problem.verification?.verdict === "false-alarm") continue;
    // One finding can name several files. The first file that Mtool can prove a change for is offered.
    let proven: Awaited<ReturnType<typeof proveCodeFix>> | undefined, first = "";
    for (const file of [...new Set([problem.place.file, ...problem.more_places.map((x) => x.file)])].slice(0, 6)) {
      if (signal?.aborted) return;
      proven = await proveCodeFix(root, { ...problem, place: { ...problem.place, file } }, runTests).catch(() => ({ reason: "The change could not be tested in a copy." }));
      if (!("reason" in proven)) break;
      first ||= `${file}: ${proven.reason}`;
    }
    if (!proven || "reason" in proven) { problem.preview = { status: "unavailable", reason: first }; continue; }
    const { file, original, changed, diff, step_id, checked } = proven, plan_id = sha(`${file}|${original}|${changed}`);
    const stored: StoredRepair = { plan_id, problem_id: problem.id, step_id, file, before: original, after: changed, changed, sha_before: sha(original), own_file: true };
    await mkdir(join(output, e.examination_id), { recursive: true });
    await writeFile(repairPath(output, e, problem.id), JSON.stringify(stored));
    problem.repair = { verified: true, plan_id, diff, retest: `${file !== problem.place.file ? `This changes ${file}. ${problem.place.file} needs a person: ${first.slice(problem.place.file.length + 2)} ` : ""}${checked} After you approve, Mtool runs the same check on the real file and puts the original back if the finding is still there.` };
  }
}

/** A change that passed its check in a copy. A remote preview never stores an applicable plan. */
export async function starterPreview(root: string, problem: HealthProblem): Promise<FixPreview> {
  const starter = STARTERS.find(s => s.title === problem.title);
  if (problem.verification?.verdict === "false-alarm") return { status: "unavailable", reason: "The verifier found conflicting evidence. Review this finding first." };
  if (!starter) {
    const proven = await proveCodeFix(root, problem);
    return "reason" in proven ? { status: "unavailable", reason: proven.reason } : { status: "ready", file: proven.file, content: proven.changed, diff: proven.diff, checked: proven.checked };
  }
  if (starter.needs && !starter.needs(root)) return { status: "unavailable", reason: "The workflow starter requires a root package.json. Choose the test command for this project's stack." };
  const { file } = starter;
  if (existsSync(join(root, file))) return { status: "unavailable", reason: "The proposed file already exists." };
  const content = starter.content(basename(root));
  const copy = await workingCopy(root);
  try {
    const target = join(copy.root, file);
    await mkdir(join(target, ".."), { recursive: true });
    await writeFile(target, content, { flag: "wx" });
    const after = await runOneStep(copy.root, "delivery", false, copy.root);
    if (after.blocked || after.problems.some(p => p.title === problem.title))
      return { status: "unavailable", reason: "The delivery check could not confirm the change in a copy." };
    return { status: "ready", file, content };
  } finally { await copy.remove(); }
}

export async function deterministicRepairs(e: Examination, output: string): Promise<void> {
  const root = realFolder(e.folder);
  const stepId = e.steps.find(s => s.id === "delivery" && s.status !== "skipped" && s.status !== "blocked")?.id;
  if (!stepId) return;
  for (const problem of e.problems) {
    if (problem.repair || !STARTERS.some(s => s.title === problem.title)) continue;
    const preview = await starterPreview(root, problem);
    if (preview.status !== "ready") continue;
    const { file, content } = preview;
    const plan_id = sha(`create|${file}|${content}`);
    const stored: StoredRepair = { plan_id, problem_id: problem.id, step_id: stepId, file, before: "", after: content, changed: content, sha_before: sha("") };
    await mkdir(join(output, e.examination_id), { recursive: true });
    await writeFile(repairPath(output, e, problem.id), JSON.stringify(stored));
    problem.repair = { verified: true, plan_id, diff: `+ create ${file} (${content.split("\n").length} lines)\n\n${content}`, retest: `Mtool will create ${file}, run the delivery check again and confirm the problem is gone.` };
    problem.preview = preview;
  }
}

/** A problem belongs to the step whose id prefix matches how it was found. */
function problemBelongs(problem: ExaminedProblem, stepId: string): boolean {
  if (problem.area === "tests") return stepId === "tests" || stepId.startsWith("pytest:");
  if (problem.area === "types") return stepId === "types";
  if (problem.area === "interface") return stepId.startsWith("page:") || stepId.startsWith("site:");
  if (problem.area === "security" || problem.area === "reliability") return stepId.startsWith("probe:") || stepId.startsWith("node:") || stepId.startsWith("check:") || stepId.startsWith("api:") || stepId.startsWith("start:");
  return false;
}

export async function loadRepair(output: string, e: Examination, problemId: string): Promise<StoredRepair | null> {
  return JSON.parse(await readFile(repairPath(output, e, problemId), "utf8").catch(() => "null")) as StoredRepair | null;
}
