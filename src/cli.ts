#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { basename, join, resolve } from "node:path";
import { initProject } from "./init/init.ts";
import type { Check } from "../contracts/evidence.ts";
import { applyFix, undoFix } from "./investigate/apply.ts";
import { createInterface } from "node:readline/promises";
import { connectionFor, findAffected } from "./investigate/affected.ts";
import { addProposal, verifyProposal } from "./investigate/verify.ts";
import { newInvestigation, runInvestigation } from "./investigate/investigate.ts";
import { investigationReport } from "./investigate/report.ts";
import { listRecipes, loadRecipe, runRecipe, saveRecipe } from "./recipes.ts";
import { aiState } from "./team/client.ts";
import { runTeam } from "./team/team.ts";
import { Store } from "./store.ts";
import { readFile } from "node:fs/promises";
import type { Investigation, NewProposal } from "../contracts/investigation.ts";
import { loadManifest, newCheck, runCheck } from "./check.ts";
import { HOME, OUTPUT, PROJECT, readPort, realFolder } from "./project.ts";
import { cloneRepository, parseRepository } from "./health/github.ts";
import { healthReport } from "./health/report.ts";
import { newReview, runReview } from "./health/review.ts";
import { selfFlows, serveSelf } from "./self.ts";
import type { SiteFlow } from "../contracts/site.ts";
import { terminalReport } from "./report.ts";
import { examine, newExamination } from "./agent/examine.ts";
import { listTools, runTool } from "./toolbox/cli.ts";
import { startServer } from "./server.ts";
import { newSiteCheck, runSiteCheck } from "./site/check.ts";
import { siteReport } from "./site/report.ts";
import { parseSiteRequest } from "./site/request.ts";

const [command, argument] = process.argv.slice(2);

const USAGE = "Usage: mtool check <build> | investigate <build> | verify <investigation> <change.json> | team <investigation> --allow-runs | fix <investigation> <change> | undo <investigation> <change> | affected <investigation> <change> [connection] | recipe save|run | site <address> --i-own-this-site [--pages=10] | init <folder> | examine [<folder>] [--allow-runs] [--fresh] | survey [<folder>] | bisect [<folder>] [--max=12] | secrets [<folder>] [--max=300] | health [<github address>] [--url=<address>] [--ai] [--allow-runs] | tools | tool <name> [field=value] | acceptance | serve   (add --project <folder> to test another project)";

// Production CLI basics: a clear Node-version error, --version, and --help — handled before any command runs.
// Set exitCode and skip the dispatch rather than process.exit(), so the registered cleanup exit-hooks run
// quietly (process.exit() mid-startup prints a synchronous-termination warning on an otherwise clean --version).
let handled = false;
if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error(`Mtool needs Node.js 22.18 or newer. You are on ${process.versions.node}. Upgrade from https://nodejs.org and try again.`);
  process.exitCode = 1;
  handled = true;
} else if (command === "--version" || command === "-v") {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  console.log(pkg.version);
  handled = true;
} else if (command === "--help" || command === "-h") {
  console.log(USAGE);
  handled = true;
}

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

const CASES = join(OUTPUT, "investigations");

/** Checks a build, then investigates the violation. */
async function investigate(build: string): Promise<Investigation | null> {
  const found = await check(build);
  if (found.verdict !== "VIOLATION") { console.log("There is no violation to investigate."); return null; }
  const { manifest } = await loadManifest();
  const inv = await runInvestigation(newInvestigation(found), found, manifest, CASES, (e) => { if (e.type === "progress") console.error(`  ${e.step}`); });
  console.log(`\n${investigationReport(inv, join(CASES, inv.investigation_id))}\n`);
  return inv;
}

/** Tests a change from a JSON file: { file, before, after, explanation }. The project itself stays as it is. */
async function verify(id: string, changeFile: string): Promise<number> {
  const inv = await new Store<Investigation>(CASES, "investigation.json").load(id);
  if (!inv || inv.status !== "finished") throw new Error(`No finished investigation ${id}`);
  const { manifest } = await loadManifest();
  const proposal = await addProposal(inv, manifest, JSON.parse(await readFile(changeFile, "utf8")) as NewProposal, "developer");
  console.log(proposal.diff);
  await verifyProposal(inv, proposal, manifest, CASES, (e) => { if (e.type === "progress") console.error(`  ${e.step}`); });
  console.log(`\n${proposal.status.toUpperCase()}: ${proposal.verification!.conclusion}`);
  return proposal.status === "verified" ? 0 : 1;
}

/** Shows the plan and waits for the developer's own yes. Nothing changes before that. */
async function fix(id: string, proposalId: string, undo: boolean): Promise<number> {
  const inv = await new Store<Investigation>(CASES, "investigation.json").load(id);
  const p = inv?.proposals.find((x) => x.id === proposalId);
  if (!inv || !p) throw new Error(`No change ${proposalId} in investigation ${id}`);
  if (undo) { await undoFix(inv, p, CASES); console.log(p.applied!.message); return 0; }
  if (!p.plan) throw new Error("Only a change that passed its tests can be applied");
  console.log(`Fix plan ${p.plan.plan_id}\n\n${p.explanation}\n\n${p.diff}\nSteps\n${p.plan.steps.map((s, i) => `  ${i + 1}. ${s}`).join("\n")}\n\nTested\n${p.plan.tested.map((t) => `  - ${t}`).join("\n")}\n\nNot tested\n${p.plan.not_tested.map((t) => `  - ${t}`).join("\n")}\n`);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await ask.question(`Change ${p.file} in your project? Type yes to approve: `).finally(() => ask.close());
  if (answer.trim().toLowerCase() !== "yes") { console.log("Not approved. Nothing changed."); return 1; }
  const { manifest } = await loadManifest();
  await applyFix(inv, p, manifest, CASES, p.plan.plan_id, (e) => { if (e.type === "progress") console.log(`  ${e.step}`); });
  console.log(`\n${p.applied!.status.toUpperCase()}: ${p.applied!.message}\nReport: ${join(CASES, id, `${p.id}-report.md`)}`);
  return p.applied!.status === "applied" ? 0 : 1;
}

/** Asks a real database which saved records the bug harmed. It is only read. */
async function affected(id: string, proposalId: string, connection?: string): Promise<number> {
  const inv = await new Store<Investigation>(CASES, "investigation.json").load(id), p = inv?.proposals.find((x) => x.id === proposalId);
  if (!inv || p?.status !== "verified") throw new Error(`No tested change ${proposalId} in investigation ${id}`);
  await findAffected(inv, p, (await loadManifest()).manifest, await connectionFor(connection), CASES, (e) => { if (e.type === "progress") console.error(`  ${e.step}`); });
  const a = p.affected!;
  console.log(`\n${a.error ?? a.summary}${a.difference === null ? "" : `. Difference in total: ${a.difference}`}`);
  for (const g of a.groups.slice(0, 30)) console.log(`  ${g.result.padEnd(12)} ${String(g.records).padStart(6)}  ${Object.entries(g.values).map(([k, v]) => `${k} ${v}`).join(", ")}: saved ${g.saved}, fixed ${g.fixed_code}. ${g.reason}`);
  if (a.query) console.log(`\n${a.query}`);
  for (const l of a.limits) console.log(`- ${l}`);
  return a.status === "error" ? 2 : 0;
}

/** Looks at a whole project of any kind. */
async function look(options: string[]): Promise<number> {
  const folder = options.find((o) => !o.startsWith("--")), e = newExamination(folder ? resolve(process.env.INIT_CWD ?? process.cwd(), folder) : PROJECT, options.includes("--allow-runs"));
  await examine(e, join(HOME, "mtool-output", "examinations"), (x) => { if (x.type === "progress") console.error(`  ${x.step}`); }, { fresh: options.includes("--fresh") });
  console.log(`\n${e.project}: ${e.verdict ?? e.status}. ${e.error ?? e.summary}\n\nParts: ${e.parts.map((x) => `${x.folder} (${x.what})`).join(", ")}\n`);
  if (e.survey) printSurvey(e.survey);
  for (const s of e.steps) console.log(`${s.status.padEnd(8)} ${String(s.found).padStart(3)}  ${(s.duration_ms / 1000).toFixed(1).padStart(6)} s  ${s.name}${s.status === "blocked" || s.status === "skipped" ? `\n              ${s.message}` : ""}`);
  if (e.saved_ms > 1000) console.log(`\nUnchanged steps were not repeated: ${(e.saved_ms / 1000).toFixed(0)} seconds saved`);
  for (const x of e.problems.slice(0, 25)) console.log(`\n${x.id} ${x.severity.toUpperCase()}${x.state === "known" ? "" : ` ${x.state}`}, ${x.proof === "ran" ? "seen while running" : "read in the code"}: ${x.title}${x.more_places.length ? ` (${x.more_places.length + 1} places)` : ""}\n   ${x.place ? `${x.place.file}:${x.place.line}  ${x.place.lines[x.place.line - x.place.first_line]?.trim().slice(0, 140)}` : x.evidence[0]?.slice(0, 200) ?? ""}\n   Fix: ${x.fix.slice(0, 220)}${x.related.length ? `\n   Meets: ${x.related.join(", ")}` : ""}`);
  if (e.problems.length > 25) console.log(`\nand ${e.problems.length - 25} more`);
  if (e.risks.length) console.log(`\nWhere several signs meet:\n${e.risks.map((r) => `  ${r.file}: ${r.reason}`).join("\n")}`);
  for (const f of e.fixed) console.log(`FIXED: ${f.title}`);
  return e.status === "error" ? 2 : e.verdict === "broken" ? 1 : 0;
}

function printSurvey(s: import("../contracts/examination.ts").Survey): void {
  console.log(`What it is made of: ${s.totals.files} files, ${s.totals.folders} folders, ${s.totals.lines} lines`);
  console.log(`Languages: ${s.languages.slice(0, 10).map((l) => `${l.name} ${l.share}%`).join(", ")}`);
  if (s.frameworks.length) console.log(`Frameworks & libraries: ${s.frameworks.map((f) => f.name).join(", ")}`);
  if (s.structure.length) console.log(`Layout: ${s.structure.slice(0, 12).map((x) => `${x.path}=${x.role}`).join(", ")}`);
  if (s.git) console.log(`Git: ${s.git.host ?? "?"} ${s.git.branch ?? ""}${s.git.uncommitted ? ` (${s.git.uncommitted} uncommitted)` : ""}`);
  if (s.duplicates.length) console.log(`\nDuplicate files (${s.duplicates.length} groups):\n${s.duplicates.slice(0, 10).map((d) => `  ${d.files.length}× identical: ${d.files.join(", ")}`).join("\n")}`);
  if (s.extra.length) console.log(`\nClutter (${s.extra.length}):\n${s.extra.slice(0, 12).map((x) => `  ${x.file} — ${x.why}`).join("\n")}`);
  if (s.unreferenced.length) console.log(`\nPossibly unused (${s.unreferenced.length}):\n${s.unreferenced.slice(0, 12).map((x) => `  ${x.file}`).join("\n")}`);
  console.log("");
}

/** Finds secrets that were ever committed to git history. */
async function secretsCmd(options: string[]): Promise<number> {
  const folder = options.find((o) => !o.startsWith("--"));
  const root = realFolder(resolve(process.env.INIT_CWD ?? process.cwd(), folder ?? "."));
  const max = Number(options.find((o) => o.startsWith("--max="))?.slice(6)) || 300;
  const { scanHistory } = await import("./agent/secret-history.ts");
  const { secrets, note } = scanHistory(root, max);
  console.log(note);
  for (const s of secrets) console.log(`  ${s.kind} in ${s.file} — commit ${s.commit} by ${s.author} on ${s.date} [${s.masked}]`);
  return secrets.length ? 1 : 0;
}

/** Finds the commit where the project's own check started failing. */
async function bisectCmd(options: string[]): Promise<number> {
  const folder = options.find((o) => !o.startsWith("--"));
  const root = realFolder(resolve(process.env.INIT_CWD ?? process.cwd(), folder ?? "."));
  const max = Number(options.find((o) => o.startsWith("--max="))?.slice(6)) || 12;
  const { bestCheck } = await import("./agent/check-command.ts");
  const check = bestCheck(root);
  if (!check) { console.error("This project ships no test/build command to trace."); return 2; }
  console.error(`Tracing with: ${check.command.join(" ")}\n`);
  const { findBreakingCommit } = await import("./agent/bisect.ts");
  const { result, note } = await findBreakingCommit(root, check.command, check.cwd, max, (s) => console.error(`  ${s}`));
  console.log(`\n${note}`);
  if (result) console.log(`\nThe check started failing at ${result.commit} — ${result.summary}\n  by ${result.author} on ${result.date}${result.last_good ? `\n  last passed at ${result.last_good}` : ""}\n  (looked at ${result.looked} commits)`);
  return 0;
}

/** Reads what a project is made of, without running it. */
async function surveyCmd(options: string[]): Promise<number> {
  const folder = options.find((o) => !o.startsWith("--"));
  const root = realFolder(resolve(process.env.INIT_CWD ?? process.cwd(), folder ?? "."));
  const { survey } = await import("./agent/survey.ts");
  console.log(`\n${basename(root)} — project companion\n`);
  printSurvey(await survey(root));
  return 0;
}

async function init(folder: string): Promise<number> {
  const target = realFolder(resolve(process.env.INIT_CWD ?? process.cwd(), folder));
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Lines are read as they come, so that prepared answers can also be piped in.
  const lines = terminal[Symbol.asyncIterator]();
  try {
    const path = await initProject(target, {
      say: (t) => console.log(t),
      ask: async (question, fallback = "") => {
        process.stdout.write(`${question}${fallback ? ` [${fallback}]` : ""}: `);
        const { value, done } = await lines.next();
        if (done) throw new Error("Setup was stopped before the last question. Nothing was written");
        return value.trim() || fallback;
      },
    });
    if (!path) { console.log("Nothing was written."); return 1; }
    console.log(`\nSaved ${path}\nFind the bug:    npm run investigate -- current --project "${target}"\nOpen Mtool:      npm start -- --project "${target}"`);
    return 0;
  } finally { terminal.close(); }
}

/** Reviews a GitHub repository, the chosen project, or Mtool itself. */
async function health(options: string[]): Promise<number> {
  const url = options.find((o) => o.startsWith("--url="))?.slice(6), address = options.find((o) => !o.startsWith("--"));
  const repo = address ? parseRepository(address) : null;
  const folder = join(repo ? join(HOME, "mtool-output") : OUTPUT, "health"), self = !repo && PROJECT === resolve(HOME), allowed = options.includes("--allow-runs");
  if (repo) console.error(`  Copying ${repo.owner}/${repo.name}`);
  const copy = repo ? await cloneRepository(repo) : null;
  try {
    let flows: SiteFlow[] = [];
    const serve = async () => { const app = await serveSelf(join(folder, "app")); flows = selfFlows(app.url); return app; };
    const review = newReview(repo ? `${repo.owner}/${repo.name}` : PROJECT);
    if (repo) review.project = `${repo.owner}/${repo.name}`;
    if (copy) review.revision = copy.revision;
    await runReview(review, copy?.root ?? PROJECT, folder, (e) => { if (e.type === "progress") console.error(`  ${e.step}`); },
      { ...(url && { url }), ...(self && !url && { serve }), get flows() { return flows; }, ai: options.includes("--ai"), runs: !repo || allowed, install: !!repo && allowed });
    console.log(`\n${healthReport(review)}\nSaved in ${join(folder, review.review_id)}`);
    return review.status === "error" ? 2 : review.verdict === "broken" ? 1 : 0;
  } finally { await copy?.remove(); }
}

async function team(id: string): Promise<number> {
  const inv = await new Store<Investigation>(CASES, "investigation.json").load(id);
  if (!inv || inv.status !== "finished") throw new Error(`No finished investigation ${id}`);
  inv.ai = aiState();
  if (inv.ai.status === "off") throw new Error(inv.ai.message);
  const { manifest } = await loadManifest();
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  await runTeam(inv, manifest, CASES, () => {}, controller.signal);
  for (const m of inv.team!.messages) console.log(`[${m.round}] ${m.from} to ${m.to}${m.proposal_id ? ` (${m.proposal_id})` : ""}: ${m.text}`);
  console.log(`\n${inv.team!.outcome} ${inv.team!.calls} AI calls, ${inv.team!.tokens} tokens.\n${inv.finding.toUpperCase()}: ${inv.summary}`);
  return inv.finding === "verified" ? 0 : 1;
}

async function recipe(action: string | undefined, args: string[]): Promise<number> {
  const { manifest } = await loadManifest();
  if (action === "save" && args.length === 2) {
    const inv = await new Store<Investigation>(CASES, "investigation.json").load(args[0]!);
    if (!inv) throw new Error(`No investigation ${args[0]}`);
    const saved = await saveRecipe(inv, manifest, args[1]);
    console.log(`Saved ${saved.recipe_id} (${saved.status}, ${saved.cases.length} cases)`);
    return 0;
  }
  if (action === "run" && args[0]) {
    const recipes = args[1] ? [await loadRecipe(args[1])] : await listRecipes();
    if (!recipes.length || recipes.includes(null)) throw new Error(args[1] ? `No recipe ${args[1]}` : "There are no recipes yet");
    let failed = 0;
    for (const r of recipes) {
      const run = await runRecipe(r!, args[0], manifest);
      console.log(`${run.status.toUpperCase()}: ${r!.name}. ${run.message}`);
      if (run.status !== "passed") failed++;
    }
    return failed ? 1 : 0;
  }
  throw new Error("Usage: mtool recipe save <investigation> <name> | recipe run <build> [recipe]");
}

async function site(url: string, flags: string[]): Promise<number> {
  const pages = flags.find((f) => f.startsWith("--pages="));
  const request = parseSiteRequest({ url, allowed: flags.includes("--i-own-this-site"), ...(pages && { max_pages: Number(pages.split("=")[1]) }) });
  const folder = join(OUTPUT, "sites");
  const result = await runSiteCheck(newSiteCheck(request), request, folder, (e) => { if (e.type === "progress") console.error(`  ${e.pages_done}/${e.pages_found} ${e.step}`); });
  console.log(`\n${siteReport(result, join(folder, result.site_check_id))}\n`);
  return result.status === "error" ? 2 : result.counts.problems ? 1 : 0;
}

if (!handled) try {
  if (command === "check" && argument) {
    const { verdict } = await check(argument);
    process.exitCode = verdict === "PASS" ? 0 : verdict === "VIOLATION" ? 1 : 2;
  } else if (command === "acceptance") process.exitCode = await acceptance();
  else if (command === "investigate" && argument) process.exitCode = (await investigate(argument))?.status === "finished" ? 0 : 2;
  else if (command === "verify" && argument && process.argv[4]) process.exitCode = await verify(argument, process.argv[4]);
  else if (command === "examine") process.exitCode = await look(process.argv.slice(3));
  else if (command === "survey") process.exitCode = await surveyCmd(process.argv.slice(3));
  else if (command === "bisect") process.exitCode = await bisectCmd(process.argv.slice(3));
  else if (command === "secrets") process.exitCode = await secretsCmd(process.argv.slice(3));
  else if (command === "health") process.exitCode = await health(process.argv.slice(3));
  else if (command === "init" && argument) process.exitCode = await init(argument);
  else if (command === "team" && argument && process.argv[4] === "--allow-runs") process.exitCode = await team(argument);
  else if ((command === "fix" || command === "undo") && argument && process.argv[4]) process.exitCode = await fix(argument, process.argv[4], command === "undo");
  else if (command === "affected" && argument && process.argv[4]) process.exitCode = await affected(argument, process.argv[4], process.argv[5]);
  else if (command === "recipe") process.exitCode = await recipe(argument, process.argv.slice(4));
  else if (command === "site" && argument) process.exitCode = await site(argument, process.argv.slice(4));
  else if (command === "tools") process.exitCode = await listTools();
  else if (command === "tool" && argument) process.exitCode = await runTool(argument, process.argv.slice(4));
  else if (command === "serve") {
    const { url } = await startServer(readPort(4317));
    console.log(`Mtool API is running at ${url}`);
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 2;
}
