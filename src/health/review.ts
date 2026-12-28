// verifier runs after the review so every finding gets a second-reading verdict
import { verifyFindings } from "../agent/verify.ts";
import { ANY_CODE, readWithReceipt } from "./source.ts";
import { withPictures } from "./assets.ts";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { HealthEvent, HealthProblem, HealthReview } from "../../contracts/health.ts";
import type { SiteCheck, SiteFlow } from "../../contracts/site.ts";
import { loadManifest } from "../check.ts";
import { startEnvironment } from "../environment.ts";
import { HOME } from "../project.ts";
import { newSiteCheck, runSiteCheck } from "../site/check.ts";
import { parseSiteRequest } from "../site/request.ts";
import { newId } from "../store.ts";
import { aiState, type Budget } from "../team/client.ts";
import { expertViews } from "./experts.ts";
import { interfaceReport } from "./interface.ts";
import { opinions } from "./opinion.ts";
import { healthReport } from "./report.ts";
import { database, delivery, documents, reliability, structure } from "./signals.ts";

import { execute, lint, packages, parts, security, tests, types, type AreaReport, type Found } from "./tools.ts";

export interface ReviewOptions {
  sitesFolder?: string;
  /** Address of a running copy of the interface. Without it the project's own app is started, when it has a manifest. */
  url?: string;
  flows?: SiteFlow[];
  /** Starts the interface when there is no address. Used by Mtool for itself. */
  serve?: () => Promise<{ url: string; close: () => Promise<void> }>;
  ai?: boolean;
  /** false for code of other people: it is read, but none of it runs. */
  runs?: boolean;
  /** Installs the packages of a fresh copy first. */
  install?: boolean;
}
const UNTRUSTED = "Not run, because this code was only copied for reading. Allow it to run to include this";

export const newReview = (project: string): HealthReview => ({
  schema_version: 1, review_id: newId(), project: basename(resolve(project)), status: "running", verdict: null, summary: "The review is running", started_at: new Date().toISOString(), finished_at: null,
  areas: [], problems: [], experts: [], ai: { used: false, model: null, message: "" }, limits: [], error: null,
});

async function openInterface(root: string, o: ReviewOptions, say: (t: string) => void): Promise<{ check: SiteCheck | null; reason: string }> {
  const folder = await mkdtemp(join(tmpdir(), "mtool-health-"));
  let close: (() => Promise<void>) | undefined;
  try {
    let url = o.url;
    if (!url && o.serve) ({ url, close } = await o.serve());
    else if (!url && resolve(root) !== resolve(HOME) && existsSync(join(root, "mtool.manifest.json"))) {
      const { manifest } = await loadManifest();
      const env = await startEnvironment(manifest, manifest.builds[0]!.id, root, root);
      ({ baseUrl: url, stop: close } = env);
    }
    if (!url) return { check: null, reason: "No address was given and the project has no mtool.manifest.json" };
    const request = parseSiteRequest({ url, allowed: true, max_pages: 15, flows: o.flows ?? [] });
    say("Opening the interface in a browser · "+new URL(request.url).origin+" · Desktop 1280×800 and mobile 390×844");
    return { check: await runSiteCheck(newSiteCheck(request), request, o.sitesFolder ?? folder, (e) => { if (e.type === "progress") say(e.step); }), reason: "" };
  } catch (e) { return { check: null, reason: `The interface could not be opened: ${(e as Error).message}` }; }
  finally { await close?.().catch(() => {}); await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }
}

const RANK = { problem: 0, warning: 1, note: 2 };
/** Among equals, what stops people or exposes them comes first. */
const ORDER = ["security", "tests", "types", "interface", "database", "reliability", "packages", "documents", "delivery", "lint", "structure", "opinion"];

/** The same complaint at many lines is one problem with many places. */
export function merge(found: Found[]): Found[] {
  const all = new Map<string, Found>();
  for (const p of found) {
    const key = `${p.area}/${p.severity}/${p.title}`, same = all.get(key);
    if (!same) all.set(key, { ...p, more_places: [...p.more_places] });
    else if (p.place) same.more_places.push({ file: p.place.file, line: p.place.line });
  }
  return [...all.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity] || ORDER.indexOf(a.area) - ORDER.indexOf(b.area) || b.more_places.length - a.more_places.length);
}

/** Reviews a whole project. Runs its tests and tools, so the developer must have asked for it. Never throws. */
export async function runReview(review: HealthReview, root: string, output: string, onEvent: (e: HealthEvent) => void = () => {}, options: ReviewOptions = {}, signal: AbortSignal = new AbortController().signal): Promise<HealthReview> {
  const say = (step: string) => onEvent({ type: "progress", step, at: new Date().toISOString() });
  const result: Partial<HealthReview> = {};
  try {
    say("Reading the source files");
    // Windows can name one folder in two ways. Tools answer with the long name.
    root = await realpath(root);
    const {files,receipt}=await readWithReceipt(root), all = await parts(root);
    review.sourceReceipt=receipt;
    say(`Read ${files.length} source files from ${receipt.seen} files encountered`);
    if (!receipt.seen) throw new Error("This project holds no files");
    // Documents, pictures and delivery can be checked in any project, also in one without program code.
    const program = files.some((f) => ANY_CODE.test(f.file));
    const reports: AreaReport[] = [];
    const runs = options.runs !== false;
    const step = async (text: string, work: () => Promise<AreaReport> | AreaReport) => { say(text); const report=await work(); reports.push(report); say(text+" · "+report.result.status+" · "+report.problems.length+" findings"); };
    const running = (area: AreaReport["result"]["area"], text: string, work: () => Promise<AreaReport>) => step(text, runs ? work : () => ({ problems: [], result: { area, status: "not_checked", message: UNTRUSTED } }));
    if (runs && options.install) for (const p of all.filter((x) => existsSync(join(x.folder, "package-lock.json")))) {
      say(`Installing packages for ${p.name || "the project"}`);
      const install=await execute(["npm", "ci", "--no-audit", "--no-fund"], p.folder, 400);
      say("npm ci · "+(install.late?"timeout":install.code===null?"no exit code":"exit "+install.code));
    }
    await step("Looking for secrets", () => security(root, files));
    await running("types", "Checking the types", () => types(root, all, files));
    await running("lint", "Checking the project's own rules", () => lint(root, all, files));
    await step("Reading the database schema and queries", () => database(files));
    await step("Looking for hidden errors and missing time limits", () => reliability(files));
    await step("Checking how the project is delivered", () => delivery(root, all, files));
    await step("Checking the documents", () => documents(root, all));
    await step("Checking the structure", () => withPictures(structure(files), root, files));
    await step("Asking npm about known weaknesses", () => packages(root, all, files));
    await running("tests", "Running the tests", () => tests(root, all, files, say));
    say("Checking whether a browser preview is available");
    const { check, reason } = !runs && !options.url ? { check: null, reason: UNTRUSTED } : await openInterface(root, options, say);
    if(check && options.sitesFolder) review.siteCheckId=check.site_check_id;
    if(check) for(const page of check.pages) {
      const target = new URL(page.url);
      say("Browser result · "+target.origin+target.pathname+" · "+(page.status?"HTTP "+page.status:"No HTTP status"));
    }
    else say("Browser check skipped · "+reason);
    reports.push(interfaceReport(check, reason, files, root));

    const found = reports.flatMap((r) => r.problems);
    const state = aiState();
    const ai: HealthReview["ai"] = { used: false, model: null, message: options.ai ? state.message : "No AI was used. Every finding comes from a tool or a test." };
    if (options.ai && state.status === "ready") {
      const budget: Budget = { calls: 0, max_calls: 12, tokens: 0, max_tokens: 200_000 };
      const { found: remarks, failed } = await opinions(files, found, budget, signal, say);
      found.push(...remarks);
      Object.assign(ai, { used: true, model: state.model, message: `${state.model} read parts of the code in ${budget.calls} calls and ${budget.tokens} tokens. Its remarks are marked "opinion" and are not tested.${failed.length ? ` Not finished: ${failed.join("; ")}.` : ""}` });
    }
    const problems = merge(found).map((p, i) => ({ id: `h${i + 1}`, ...p }));
    const checked = new Set(reports.filter((r) => r.result.status !== "not_checked").map((r) => r.result.area));
    if (ai.used) checked.add("opinion");
    const count = (s: string) => problems.filter((p) => p.severity === s).length;
    // Only proof can call a project broken. An opinion or a style rule cannot.
    const broken = problems.some((p) => p.severity === "problem" && ["tests", "types", "security"].includes(p.area)) || !!check?.findings.some((f) => f.severity === "problem" && ["page_error", "broken_link", "failed_request", "flow"].includes(f.category));
    const say_n = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
    Object.assign(result, {
      status: "finished", areas: reports.map((r) => r.result), problems, experts: expertViews(problems, files, checked), ai,
      verdict: broken ? "broken" : count("problem") || count("warning") ? "needs_work" : program ? "healthy" : null,
      summary: problems.length ? `${say_n(count("problem"), "problem")}, ${say_n(count("warning"), "warning")} and ${say_n(count("note"), "note")}. Start with: ${problems[0]!.title}.` : program ? "The checks found nothing." : "The documents have no known mistake. There is no program code to check.",
      limits: [
        ...(program ? [] : ["No program code was found, so only documents, pictures, delivery and stored secrets were checked"]),
        ...reports.filter((r) => r.result.status === "not_checked").map((r) => `${r.result.area}: ${r.result.message}`), ...(check?.limits ?? []),
        "A clean result means that these checks found nothing. It does not prove that the project has no mistakes", "Whether people need the product cannot be seen in its code",
      ],
    } satisfies Partial<HealthReview>);
  } catch (e) { Object.assign(result, { status: "error", summary: "The review could not finish", error: (e as Error).message }); }
  // Second-reading verdicts: deterministic, no AI, reads only files already in the folder. Never changes the engine's claim, only annotates it.
  try {
    if (Array.isArray((result as { problems?: unknown }).problems)) {
      const { confirmed, suspect, needs_human, total, findings } = await verifyFindings(root, (result as { problems: HealthProblem[] }).problems);
      const isClone = options.install === true || options.runs === false && /mtool-agent-/.test(root);
      const annotated = (result as { problems: HealthProblem[] }).problems.map((p, i) => {
        const v = findings[i] ? { verification: { verdict: findings[i]!.verdict, reason: findings[i]!.reason } } : {};
        // A GitHub review runs in a disposable clone, so there is nothing a user can "apply" from here.
        const preview = isClone ? { preview: { status: "unavailable" as const, reason: "This review ran on a downloaded copy. Apply fixes on a local checkout." } } : {};
        return { ...p, ...v, ...preview };
      });
      (result as { problems: HealthProblem[]; verification?: unknown }).problems = annotated;
      (result as { verification?: unknown }).verification = { total, confirmed, suspect, needs_human };
    }
  } catch (e) { say(`verifier skipped: ${(e as Error).message}`); }
  const final: HealthReview = { ...review, ...result, finished_at: new Date().toISOString() };
  const folder = join(output, review.review_id);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "health.json"), JSON.stringify(final, null, 2));
  await writeFile(join(folder, "health.md"), healthReport(final));
  Object.assign(review, final);
  onEvent({ type: "done", step: final.summary, at: final.finished_at! });
  return review;
}
