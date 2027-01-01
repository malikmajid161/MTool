import { mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ApiError, Check, CheckListItem, ProgressEvent, Project } from "../contracts/evidence.ts";
import type { Investigation, InvestigationEvent, InvestigationListItem, NewProposal } from "../contracts/investigation.ts";
import type { SiteCheck, SiteCheckListItem, SiteEvent } from "../contracts/site.ts";
import { loadManifest, newCheck, runCheck } from "./check.ts";
import { HOME, OUTPUT, PROJECT, PROJECT_ID } from "./project.ts";
import { Watcher } from "./watch.ts";
import type { HealthEvent, HealthListItem, HealthReview } from "../contracts/health.ts";
import { cloneRepository, parseRepository } from "./health/github.ts";
import { newReview, runReview, type ReviewOptions } from "./health/review.ts";
import { selfFlows, serveSelf } from "./self.ts";
import { RequestError } from "./errors.ts";
import { toSarif } from "./health/sarif.ts";
import { askAi } from "./investigate/ai.ts";
import { aiState } from "./team/client.ts";
import { runTeam } from "./team/team.ts";
import { newInvestigation, runInvestigation, save as saveInvestigation } from "./investigate/investigate.ts";
import { applyFix, assertApproved, undoFix } from "./investigate/apply.ts";
import { connectionFor, findAffected } from "./investigate/affected.ts";
import { addProposal, verifyProposal } from "./investigate/verify.ts";
import { Jobs } from "./jobs.ts";
import { listRecipes, loadRecipe, runRecipe, saveRecipe } from "./recipes.ts";
import { toRule } from "./manifest.ts";
import { newSiteCheck, runSiteCheck } from "./site/check.ts";
import { parseSiteRequest } from "./site/request.ts";
import { ID, Store } from "./store.ts";
import { setupRoutes, type SetupOptions } from "./init/routes.ts";
import type { Notice, Shown } from "./notify.ts";
import { examinationRoutes } from "./agent/routes.ts";
import { toolboxRoutes } from "./toolbox/routes.ts";

const UI = join(HOME, "ui", "dist");
const LOCAL = new Set(["127.0.0.1", "localhost"]);
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };
const PAGE_HEADERS = {
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
};
const missing = (what: string) => new RequestError(404, "not_found", `No such ${what}`);
const isLocal = (url: string) => { try { return LOCAL.has(new URL(url).hostname); } catch { return false; } };

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  // A plain form on another website cannot send this content type.
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new RequestError(415, "json_required", "Send Content-Type: application/json");
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 200_000) throw new RequestError(413, "too_large", "Request is too large");
  }
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new RequestError(400, "invalid_json", "Request is not valid JSON"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new RequestError(400, "invalid_json", "Send a JSON object");
  return body as Record<string, unknown>;
}

async function sendImage(res: ServerResponse, path: string) {
  const image = await readFile(path).catch(() => { throw missing("screenshot"); });
  res.writeHead(200, { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" });
  res.end(image);
}

async function serveUi(path: string, res: ServerResponse) {
  const wanted = resolve(UI, `.${path === "/" ? "/index.html" : path}`);
  const inside = !relative(UI, wanted).startsWith("..") && wanted.startsWith(UI + sep);
  const file = inside ? await readFile(wanted).catch(() => null) : null;
  // Unknown paths without a file extension belong to the UI's own router.
  const page = file ?? (extname(path) ? null : await readFile(join(UI, "index.html")).catch(() => null));
  if (!page) throw new RequestError(404, "not_found", "The UI is not built yet. Run npm run build in ui/.");
  res.writeHead(200, { "Content-Type": file ? (TYPES[extname(wanted)] ?? "application/octet-stream") : TYPES[".html"], ...PAGE_HEADERS });
  res.end(page);
}

export interface ServerOptions { output?: string; checkRunner?: typeof runCheck; siteRunner?: typeof runSiteCheck; /** Starts Mtool again for another project. */ open?: SetupOptions["open"]; projectList?: string; /** File of the agent's memory, for tests. */ memory?: string; init?: SetupOptions["init"]; /** Replaces the notification of the operating system, for tests. */ notify?: (n: Notice) => Promise<Shown> }

export async function startServer(port: number, options: ServerOptions = {}): Promise<{ url: string; close: () => Promise<void> }> {
  const { output = OUTPUT, checkRunner = runCheck, siteRunner = runSiteCheck } = options;
  const jobs = new Jobs();
  const checks = new Store<Check>(output, "evidence.json");
  const sitesFolder = join(output, "sites");
  const healthFolder = join(output, "health");
  const reviews = new Store<HealthReview>(healthFolder, "health.json");
  const sites = new Store<SiteCheck>(sitesFolder, "site.json");

  const casesFolder = join(output, "investigations");
  const cases = new Store<Investigation>(casesFolder, "investigation.json");
  const findCase = async (id: string) => {
    const inv = await cases.load(id);
    if (!inv) throw missing("investigation");
    // The key can be added or removed after the investigation was saved.
    const now = aiState();
    if ((now.status === "off") !== (inv.ai.status === "off")) Object.assign(inv.ai, { status: now.status, model: now.model, message: now.message });
    // Mtool may have been closed while the team was working.
    if (inv.team?.status === "running" && !jobs.isRunning("investigation", id)) Object.assign(inv.team, { status: "stopped", outcome: "Mtool was closed while the team was working. Finished experiments are kept." });
    if (!jobs.isRunning("investigation", id)) for (const p of inv.proposals) if (p.applied?.status === "applying") Object.assign(p.applied, { status: "interrupted", message: `Mtool was closed while it applied this fix. Undo it to be sure that ${p.file} is the original.` });
    return inv;
  };
  const findProposal = (inv: Investigation, pid: string) => {
    const p = inv.proposals.find((x) => x.id === pid);
    if (!p) throw missing("proposal");
    return p;
  };
  /** A result can be complete in memory while its browser and database still close. Until the slot is free it is shown as running. */
  let working: { id: string; show: (inv: Investigation) => void } | null = null;
  const work = (inv: Investigation, show: (copy: Investigation) => void, job: (send: (e: InvestigationEvent) => void) => Promise<unknown>) => {
    const id = inv.investigation_id;
    const running = jobs.run<InvestigationEvent, unknown>("investigation", id, job);
    const mine = working = { id, show };
    background(cases, id, inv, running.finally(() => { if (working === mine) working = null; }));
  };
  const showProposal = (pid: string, show: (p: Investigation["proposals"][number]) => void) => (inv: Investigation) => { const p = inv.proposals.find((x) => x.id === pid); if (p) show(p); };
  const shown = (inv: Investigation): Investigation => {
    if (working?.id !== inv.investigation_id || !jobs.isRunning("investigation", inv.investigation_id)) return inv;
    const copy = structuredClone(inv);
    working.show(copy);
    return copy;
  };
  let stopTeam: { id: string; controller: AbortController } | null = null;
  const finishedCase = async (id: string) => {
    const inv = await findCase(id);
    jobs.assertFree();
    if (inv.status !== "finished") throw new RequestError(400, "not_finished", "This investigation has no finished result");
    return inv;
  };

  /** Holds the result in memory while it is produced. Failures inside a job are part of its result. */
  const background = <T extends { started_at: string }>(store: Store<T>, id: string, value: T, work: Promise<unknown>) => {
    store.hold(id, value);
    void work.catch((e: Error) => console.error(`Job ${id} failed: ${e.message}`)).finally(() => store.release(id));
  };

  /** A page that was opened for another project must not start work here. */
  const sameProject = (id: unknown) => {
    if (id !== undefined && id !== PROJECT_ID) throw new RequestError(409, "other_project", `This Mtool tests ${PROJECT}. Reload the page`);
  };
  const startCheck = async (build: unknown): Promise<string> => {
    const { manifest, hash } = await loadManifest();
    if (typeof build !== "string" || !manifest.builds.some((b) => b.id === build)) throw new RequestError(400, "unknown_build", `Choose one of: ${manifest.builds.map((b) => b.id).join(", ")}`);
    jobs.assertFree();
    const check = newCheck(manifest, hash, build);
    background(checks, check.check_id, check, jobs.run<ProgressEvent, Check>("check", check.check_id, (send) => checkRunner(check, manifest, send)));
    return check.check_id;
  };
  const watcher = new Watcher(PROJECT, PROJECT_ID, startCheck);

  const routes: Record<string, (req: IncomingMessage, res: ServerResponse, p: string[]) => Promise<void> | void> = {
    "GET project": async (_req, res) => {
      const { manifest: m } = await loadManifest();
      json(res, 200, { project_id: PROJECT_ID, folder: PROJECT, name: m.name, rule: toRule(m.stage_rules, m.primary_rule), stage_rules: m.stage_rules, builds: m.builds.map(({ id, label }) => ({ id, label })), cases: m.cases } satisfies Project);
    },

    "GET checks": async (_req, res) => json(res, 200, (await checks.list()).map(({ check_id, build, status, verdict, summary, started_at, finished_at }): CheckListItem => ({ check_id, build, status, verdict, summary, started_at, finished_at }))),
    "GET watch": (_req, res) => json(res, 200, watcher.state),
    "POST watch": async (req, res) => {
      const { active, build, project_id } = await readBody(req);
      if (active === false) return json(res, 200, watcher.stop());
      const { manifest } = await loadManifest();
      sameProject(project_id);
      if (typeof build !== "string" || !manifest.builds.some((b) => b.id === build)) throw new RequestError(400, "unknown_build", `Choose one of: ${manifest.builds.map((b) => b.id).join(", ")}`);
      json(res, 200, await watcher.start(build));
    },
    "POST checks": async (req, res) => {
      const { build, project_id } = await readBody(req);
      sameProject(project_id);
      json(res, 202, { check_id: await startCheck(build) });
    },
    "GET checks/:id": async (_req, res, [id]) => { const c = await checks.load(id!); if (!c) throw missing("check"); json(res, 200, c); },
    "GET checks/:id/events": async (req, res, [id]) => {
      const c = await checks.load(id!);
      if (!c) throw missing("check");
      jobs.stream("check", id!, req, res, { type: "done", run_id: null, step: c.summary, at: c.finished_at ?? c.started_at } as ProgressEvent);
    },
    "GET checks/:id/screenshots/:name": (_req, res, [id, name]) => {
      if (!ID.test(id!) || !/^(working-1|working-2|failing)$/.test(name!)) throw missing("screenshot");
      return sendImage(res, checks.path(id!, `${name}.png`));
    },

    "GET site-checks": async (_req, res) => json(res, 200, (await sites.list()).map(({ site_check_id, url, status, summary, counts, started_at }): SiteCheckListItem => ({ site_check_id, url, status, summary, counts, started_at }))),
    "POST site-checks": async (req, res) => {
      const request = parseSiteRequest(await readBody(req));
      jobs.assertFree();
      const check = newSiteCheck(request);
      background(sites, check.site_check_id, check, jobs.run<SiteEvent, SiteCheck>("site", check.site_check_id, (send) => siteRunner(check, request, sitesFolder, send)));
      json(res, 202, { site_check_id: check.site_check_id });
    },
    "GET site-checks/:id": async (_req, res, [id]) => { const c = await sites.load(id!); if (!c) throw missing("website check"); json(res, 200, jobs.isRunning("site", id!) ? { ...c, status: "running" } : c); },
    "GET site-checks/:id/events": async (req, res, [id]) => {
      const c = await sites.load(id!);
      if (!c) throw missing("website check");
      jobs.stream("site", id!, req, res, { type: "done", step: c.summary, pages_done: c.pages.length, pages_found: c.pages.length, at: c.finished_at ?? c.started_at } as SiteEvent);
    },
    "GET site-checks/:id/screenshots/:name": (_req, res, [id, name]) => {
      if (!ID.test(id!) || !/^(p\d{1,2}-(desktop|mobile|action[0-9]{1,3})|flow\d{1,2})$/.test(name!)) throw missing("screenshot");
      return sendImage(res, sites.path(id!, `${name}.png`));
    },

    "GET investigations": async (_req, res) => json(res, 200, (await cases.list()).map(({ investigation_id, check_id, build, status, finding, summary, started_at }): InvestigationListItem => ({ investigation_id, check_id, build, status, finding, summary, started_at }))),
    "POST investigations": async (req, res) => {
      const { check_id } = await readBody(req);
      const check = typeof check_id === "string" ? await checks.load(check_id) : null;
      if (!check) throw missing("check");
      jobs.assertFree();
      const inv = newInvestigation(check);
      const { manifest } = await loadManifest();
      work(inv, (x) => { x.status = "running"; }, (send) => runInvestigation(inv, check, manifest, casesFolder, send));
      json(res, 202, { investigation_id: inv.investigation_id });
    },
    "GET investigations/:id": async (_req, res, [id]) => json(res, 200, shown(await findCase(id!))),
    "GET investigations/:id/events": async (req, res, [id]) => {
      const inv = await findCase(id!);
      jobs.stream("investigation", id!, req, res, { type: "done", step: inv.summary, at: inv.finished_at ?? inv.started_at } as InvestigationEvent);
    },
    "GET investigations/:id/screenshots/:name": (_req, res, [id, name]) => {
      if (!ID.test(id!) || !/^(e\d{1,3}|p\d{1,3}-(baseline|changed|restored|applied)-\d{1,3})$/.test(name!)) throw missing("screenshot");
      return sendImage(res, cases.path(id!, `${name}.png`));
    },
    "POST investigations/:id/proposals": async (req, res, [id]) => {
      const body = await readBody(req);
      const inv = await finishedCase(id!);
      const proposal = await addProposal(inv, (await loadManifest()).manifest, body as unknown as NewProposal, "developer");
      await saveInvestigation(inv, casesFolder);
      json(res, 201, proposal);
    },
    "POST investigations/:id/proposals/:pid/run": async (req, res, [id, pid]) => {
      await readBody(req);
      const inv = await finishedCase(id!);
      const proposal = findProposal(inv, pid!);
      if (proposal.applied?.status === "applied") throw new RequestError(409, "already_applied", "This fix is already in your project. Undo it before you test it again");
      const { manifest } = await loadManifest();
      work(inv, showProposal(proposal.id, (p) => { p.status = "running"; }), (send) => verifyProposal(inv, proposal, manifest, casesFolder, send));
      json(res, 202, {});
    },
    "POST investigations/:id/proposals/:pid/apply": async (req, res, [id, pid]) => {
      const { plan_id } = await readBody(req);
      const inv = await finishedCase(id!);
      const proposal = findProposal(inv, pid!);
      const { manifest } = await loadManifest();
      await assertApproved(inv, proposal, manifest, plan_id);
      work(inv, showProposal(proposal.id, (p) => { if (p.applied) p.applied.status = "applying"; }), (send) => applyFix(inv, proposal, manifest, casesFolder, plan_id, send));
      json(res, 202, {});
    },
    "POST investigations/:id/proposals/:pid/undo": async (req, res, [id, pid]) => {
      await readBody(req);
      const inv = await finishedCase(id!);
      const proposal = findProposal(inv, pid!);
      await undoFix(inv, proposal, casesFolder);
      json(res, 200, proposal);
    },
    "POST investigations/:id/proposals/:pid/affected": async (req, res, [id, pid]) => {
      const { connection } = await readBody(req);
      const inv = await finishedCase(id!);
      const proposal = findProposal(inv, pid!);
      if (proposal.status !== "verified") throw new RequestError(400, "not_verified", "Test the change first. Only a change that passed shows which value is right");
      const address = await connectionFor(connection);
      const { manifest } = await loadManifest();
      work(inv, showProposal(proposal.id, (p) => { if (p.affected) p.affected.status = "running"; }), (send) => findAffected(inv, proposal, manifest, address, casesFolder, send));
      json(res, 202, {});
    },
    "GET investigations/:id/proposals/:pid/report": async (_req, res, [id, pid]) => {
      const proposal = findProposal(await findCase(id!), pid!);
      const text = await readFile(cases.path(id!, `${proposal.id}-report.md`), "utf8").catch(() => { throw missing("fix report"); });
      res.writeHead(200, { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="fix-report-${proposal.id}.md"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(text);
    },
    "POST investigations/:id/ask-ai": async (req, res, [id]) => {
      await readBody(req);
      const inv = await finishedCase(id!);
      if (inv.ai.status === "off") throw new RequestError(400, "ai_off", inv.ai.message);
      const { manifest } = await loadManifest();
      work(inv, (x) => { x.ai.status = "running"; }, (send) => askAi(inv, manifest, casesFolder, send));
      json(res, 202, {});
    },

    "POST investigations/:id/team": async (req, res, [id]) => {
      const { allow_runs } = await readBody(req);
      const inv = await finishedCase(id!);
      if (inv.ai.status === "off") throw new RequestError(400, "ai_off", inv.ai.message);
      if (allow_runs !== true) throw new RequestError(400, "not_allowed", "Allow the team to run its changes in a temporary copy on this computer");
      if (!inv.code.length) throw new RequestError(400, "no_code", "No code was located for this failure, so the team has nothing to change");
      const { manifest } = await loadManifest();
      const controller = new AbortController();
      stopTeam = { id: id!, controller };
      work(inv, (x) => { if (x.team) x.team.status = "running"; }, (send) => runTeam(inv, manifest, casesFolder, send, controller.signal).finally(() => { stopTeam = null; }));
      json(res, 202, {});
    },
    "POST investigations/:id/team/stop": async (req, res, [id]) => {
      await readBody(req);
      if (stopTeam?.id !== id) throw new RequestError(400, "not_running", "No team is working on this investigation");
      stopTeam!.controller.abort();
      json(res, 202, {});
    },

    "GET health-reviews": async (_req, res) => json(res, 200, (await reviews.list()).map(({ review_id, project, status, verdict, summary, started_at }): HealthListItem => ({ review_id, project, status, verdict, summary, started_at }))),
    "GET health-reviews/:id/sarif": async (_req, res, [id]) => { const review = await reviews.load(id!); if (!review) throw missing("review"); json(res, 200, toSarif(review)); },
    "POST health-reviews": async (req, res) => {
      const { repository, allow_runs, ai } = await readBody(req);
      const repo = repository === undefined || repository === null || repository === "" ? null : parseRepository(String(repository));
      // Without a repository, a review would scan this Mtool installation itself. That only makes sense when the caller opted in to running its tools,
      // and usually they meant to send a GitHub URL. Tell the caller which field is missing, first.
      if (!repo && repository !== undefined && repository !== null) throw new RequestError(400, "invalid_repository", "Give the address of a GitHub repository, such as https://github.com/owner/name");
      if (!repo && allow_runs === undefined) throw new RequestError(400, "missing_field", "Send a repository URL, or set allow_runs:true to review this Mtool installation");
      if (!repo && allow_runs !== true) throw new RequestError(400, "not_allowed", "Allow Mtool to run the tests and tools of your project");
      if (ai === true && aiState().status === "off") throw new RequestError(400, "ai_off", aiState().message);
      const review = newReview(PROJECT);
      if (repo) review.project = `${repo.owner}/${repo.name}`;
      background(reviews, review.review_id, review, jobs.run<HealthEvent, void>("health", review.review_id, async (send) => {
        let copy: Awaited<ReturnType<typeof cloneRepository>> | undefined, flows: ReviewOptions["flows"] = [];
        try {
          if (repo) { send({ type: "progress", step: `Copying ${review.project}`, at: new Date().toISOString() }); copy = await cloneRepository(repo); review.revision = copy.revision; }
          const self = !repo && resolve(PROJECT) === resolve(HOME);
          const serve = async () => { const app = await serveSelf(join(healthFolder, "app")); flows = selfFlows(app.url); return app; };
          await runReview(review, copy?.root ?? PROJECT, healthFolder, send, { sitesFolder, ...(self && { serve }), get flows() { return flows; }, ai: ai === true, runs: !repo || allow_runs === true, install: !!repo && allow_runs === true });
        } catch (e) {
          Object.assign(review, { status: "error", summary: "The review could not start", error: (e as Error).message, finished_at: new Date().toISOString() });
          await mkdir(join(healthFolder, review.review_id), { recursive: true });
          await writeFile(join(healthFolder, review.review_id, "health.json"), JSON.stringify(review, null, 2));
        } finally { await copy?.remove(); }
      }));
      json(res, 202, { review_id: review.review_id });
    },
    "GET health-reviews/:id": async (_req, res, [id]) => { const r = await reviews.load(id!); if (!r) throw missing("health review"); json(res, 200, jobs.isRunning("health", id!) ? { ...r, status: "running" } : r); },
    "GET health-reviews/:id/events": async (req, res, [id]) => { const r = await reviews.load(id!); if (!r) throw missing("health review"); jobs.stream("health", id!, req, res, { type: "done", step: r.summary, at: r.finished_at } as HealthEvent); },
    "GET health-reviews/:id/report": async (_req, res, [id]) => {
      if (!(await reviews.load(id!))) throw missing("health review");
      const text = await readFile(reviews.path(id!, "health.md"), "utf8").catch(() => { throw missing("report"); });
      res.writeHead(200, { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": 'attachment; filename="health-review.md"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(text);
    },
    // Setup plan for a review's missing types/lint: exact files + dev deps + commands, bound to the folder.
    "POST health-reviews/:id/setup-plans": async (req, res, [id]) => {
      if (!(await reviews.load(id!))) throw missing("health review");
      const { area, folder } = await readBody(req);
      if (area !== "types" && area !== "lint") throw new RequestError(400, "bad_area", "Set area to 'types' or 'lint'");
      const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
      if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of the reviewed project folder");
      const { setupPlan } = await import("./agent/setup-plan.ts");
      const out = await setupPlan(path, area, healthFolder);
      if ("blocked" in out) throw new RequestError(400, "cannot_setup", out.blocked);
      json(res, 200, out.plan);
    },
    // Apply an approved setup plan: create config, add dev deps, install, re-check, roll back on failure.
    "POST health-reviews/:id/setup-plans/:plan_id/apply": async (req, res, [id, planId]) => {
      if (!(await reviews.load(id!))) throw missing("health review");
      const { folder } = await readBody(req);
      const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
      if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of the reviewed project folder");
      jobs.assertFree();
      const { applySetupPlan } = await import("./agent/setup-plan.ts");
      json(res, 200, await jobs.run("setup" as never, path, () => applySetupPlan(path, planId!, healthFolder)));
    },
    "GET recipes": async (_req, res) => json(res, 200, await listRecipes()),
    "POST recipes": async (req, res) => {
      const { investigation_id, name } = await readBody(req);
      const inv = typeof investigation_id === "string" ? await cases.load(investigation_id) : null;
      if (!inv) throw missing("investigation");
      json(res, 201, await saveRecipe(inv, (await loadManifest()).manifest, name));
    },
    "POST recipes/:id/runs": async (req, res, [id]) => {
      const { build } = await readBody(req);
      const recipe = await loadRecipe(id!);
      if (!recipe) throw missing("recipe");
      const { manifest } = await loadManifest();
      if (typeof build !== "string" || !manifest.builds.some((b) => b.id === build)) throw new RequestError(400, "unknown_build", `Choose one of: ${manifest.builds.map((b) => b.id).join(", ")}`);
      json(res, 200, await jobs.run("recipe", recipe.recipe_id, () => runRecipe(recipe, build, manifest)));
    },
  };
  const setup = setupRoutes({ project: PROJECT, list: options.projectList ?? join(HOME, "mtool-output", "projects.json"), open: options.open, init: options.init }, { json, readBody, jobs });
  const agent = examinationRoutes(options.output ? join(output, "examinations") : join(HOME, "mtool-output", "examinations"), { json, readBody, jobs, sites, sitesFolder, address: () => `http://127.0.0.1:${(server.address() as AddressInfo | null)?.port ?? port}`, notify: options.notify }, options.memory);
  const toolbox = toolboxRoutes(PROJECT, output, { json, readBody, sameProject, jobs });
  const table = Object.entries({ ...routes, ...toolbox.routes, ...setup, ...agent.routes }).map(([key, handler]) => {
    const [method, pattern] = key.split(" ") as [string, string];
    return { method, parts: pattern.split("/"), handler };
  });

  const route = async (req: IncomingMessage, res: ServerResponse) => {
    if (!isLocal(`http://${req.headers.host}`) || (req.headers.origin && !isLocal(req.headers.origin))) throw new RequestError(403, "local_only", "Mtool accepts requests from this computer only");
    let path: string;
    try {
      const sent = decodeURIComponent(req.url!.split(/[?#]/)[0]!);
      // new URL() resolves "..", so the check uses the path as it was sent.
      if (sent.split(/[\\/]/).includes("..")) throw missing("address");
      path = decodeURIComponent(new URL(req.url!, "http://localhost").pathname);
    } catch (e) { if (e instanceof RequestError) throw e; throw new RequestError(400, "bad_path", "The address is not valid"); }
    if (path !== "/api" && !path.startsWith("/api/")) {
      if (req.method !== "GET") throw new RequestError(405, "method_not_allowed", "Use GET");
      return serveUi(path, res);
    }
    const parts = path.split("/").slice(2);
    const match = table.find((r) => r.method === req.method && r.parts.length === parts.length && r.parts.every((p, i) => p.startsWith(":") || p === parts[i]));
    if (!match) throw missing("address");
    return match.handler(req, res, parts.filter((_, i) => match.parts[i]!.startsWith(":")));
  };

  const server = http.createServer((req, res) => {
    route(req, res).catch((error: unknown) => {
      const e = error instanceof RequestError ? error : new RequestError(500, "internal", (error as Error).message);
      if (res.headersSent) return res.destroy();
      json(res, e.status, { error: { code: e.code, message: e.message, ...(e.checkId && { check_id: e.checkId }), ...(e.job && { job: e.job }) } } satisfies ApiError);
    });
  });
  await new Promise<void>((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done));
  // Production safety net: request handlers already catch their own errors (see createServer above), but a stray
  // rejection or exception from a timer, watcher or child-process callback must not take the whole server down.
  // Log it loudly and keep serving — on a single-user local tool, surviving a background bug beats dying mid-session.
  const onRejection = (reason: unknown) => console.error(`[mtool] unhandled rejection (server still up): ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`);
  const onException = (err: Error) => console.error(`[mtool] uncaught exception (server still up): ${err.stack ?? err.message}`);
  process.on("unhandledRejection", onRejection);
  process.on("uncaughtException", onException);
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => { process.off("unhandledRejection", onRejection); process.off("uncaughtException", onException); watcher.stop(); await agent.close(); await toolbox.close(); await new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }); },
  };
}
