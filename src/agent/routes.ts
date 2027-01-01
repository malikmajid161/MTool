import { aiState } from "../team/client.ts";
import { readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, isAbsolute, join } from "node:path";
import type { Examination, ExaminationEvent, ExaminationListItem, RepairResult } from "../../contracts/examination.ts";
import { RequestError } from "../errors.ts";
import type { Jobs } from "../jobs.ts";
import { recheckWebsite } from "./website-recheck.ts";
import type { SiteCheck, SiteEvent } from "../../contracts/site.ts";
import { newId, Store } from "../store.ts";
import { examine, newExamination } from "./examine.ts";
import { notify as systemNotice, type Notice, type Shown } from "../notify.ts";
import { RULES } from "./memory.ts";
import { MOST_FOLDERS, Workspace, type Finished } from "./workspace.ts";
import { applyFix, applyRepair, undoFix, undoRepair, verifyFix, type AppliedFix } from "./fix.ts";

type Handler = (req: IncomingMessage, res: ServerResponse, p: string[]) => Promise<void> | void;
interface Tools { sites: Store<SiteCheck>; sitesFolder: string; /** Where this server can be reached, for a link in a notification. */ address?: () => string; notify?: (n: Notice) => Promise<Shown>; json: (res: ServerResponse, status: number, body: unknown) => void; readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>; jobs: Jobs }

export function examinationRoutes(output: string, { json, readBody, jobs, sites, sitesFolder, address = () => "http://127.0.0.1:4317", notify = systemNotice }: Tools, memory?: string): { routes: Record<string, Handler>; close: () => Promise<void> } {
  const all = new Store<Examination>(output, "examination.json"), stops = new Map<string, AbortController>();
  const load = async (id: string) => { const e = await all.load(id); if (!e) throw new RequestError(404, "not_found", "No such examination"); return e; };
  // Keep the original report immutable. Only the link to the latest result changes.
  async function reportWithLinks(e: Examination) {
    const readLink = async (name: string): Promise<RepairResult | undefined> => {
      try { return JSON.parse(await readFile(all.path(e.examination_id, name), "utf8")); }
      catch { return undefined; }
    };
    const [before, after] = await Promise.all([readLink("last-repair.json"), readLink("repair-result.json")]);
    return { ...e,
      ...(before?.source === e.examination_id && before.original === e.folder && { last_repair: before }),
      ...(after?.report === e.examination_id && after.folder === e.folder && { repair_result: after }),
    };
  }
  const existing = async (folder: unknown) => {
    const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
    if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
    return path;
  };
  const tell = ({ project, reason, report, error }: Finished) => {
    if (!workspace.notifications) return;
    const news = report?.problems.filter((p) => p.state !== "known") ?? [], gone = report?.fixed.length ?? 0, count = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const text = error ? `The check could not finish: ${error}` : [news.length ? `${count(news.length, "new finding")}. First: ${news[0]!.title}` : "Nothing new was found", gone ? `${count(gone, "finding")} no longer there` : ""].filter(Boolean).join(". ");
    void notify({ title: `${project}: ${reason}`, text, url: report ? `${address()}/?examination=${report.examination_id}` : `${address()}/?projects` }).then((r) => { if (!r.shown) console.error(`[mtool] notification not shown: ${r.message}`); });
  };
  const workspace: Workspace = new Workspace({
    store: join(dirname(output), "workspace"), rules: RULES, finished: tell,
    examine: async ({ folder, allow_runs, signal, started, step }) => {
      const e = newExamination(folder, allow_runs), id = e.examination_id, stop = new AbortController(), end = () => stop.abort();
      signal.addEventListener("abort", end, { once: true });
      try {
        // An ordinary examination: it is listed, can be opened and stopped, and reuses steps whose files did not change.
        return await jobs.runWhenFree<ExaminationEvent, Examination>("examination", id, signal, async (send) => {
          e.started_at = new Date().toISOString();
          all.hold(id, e); stops.set(id, stop);
          await started(id);
          return examine(e, output, (x) => { send(x); if (x.type === "progress") step(x.step, x.shot); }, { signal: stop.signal, ...(sitesFolder && { sitesFolder }), ...(memory && { memory }) });
        });
      } finally { signal.removeEventListener("abort", end); stops.delete(id); all.release(id); }
    },
  });
  return {
    close: async () => { for (const s of stops.values()) s.abort(); await workspace.close(); },
    routes: {
      // Connected folders: examined on connect and again after a big change. See contracts/workspace.ts.
      "GET workspace": async (_req, res) => json(res, 200, { folders: (await workspace.ready, workspace.folders()), notifications: workspace.notifications }),
      "POST workspace": async (req, res) => {
        const { folder, allow_runs } = await readBody(req), path = await existing(folder), known = workspace.folders();
        if (known.length >= MOST_FOLDERS && !known.some((x) => x.folder === path)) throw new RequestError(409, "too_many_folders", `At most ${MOST_FOLDERS} folders can be connected. Remove one first`);
        json(res, 202, workspace.connect(path, allow_runs === true));
      },
      "POST workspace/remove": async (req, res) => {
        const { folder } = await readBody(req); // the folder itself may be gone already
        if (typeof folder !== "string" || !workspace.remove(folder)) throw new RequestError(404, "not_found", "This folder is not connected");
        json(res, 200, {});
      },
      "POST workspace/notifications": async (req, res) => {
        const { on } = await readBody(req);
        if (typeof on !== "boolean") throw new RequestError(400, "bad_value", "Send on: true or false");
        await workspace.setNotifications(on);
        // A real sample, so the person knows at once whether this computer shows them.
        const sample = on ? await notify({ title: "Mtool notifications are on", text: "You will hear about every check that starts by itself.", url: `${address()}/?projects` }) : { shown: false, message: "" };
        json(res, 200, { on, ...sample });
      },
      "GET workspace/events": async (req, res) => {
        await workspace.ready;
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        req.on("close", workspace.listen((x) => { res.write(`data: ${JSON.stringify(x)}\n\n`); }));
      },
      "POST examinations": async (req, res) => {
        const { folder, allow_runs, fresh, ai } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        const repairs = ai === true && allow_runs === true;
        if (repairs && aiState().status !== "ready") throw new RequestError(400, "ai_off", aiState().message);
        jobs.assertFree();
        const e = newExamination(path, allow_runs === true), id = e.examination_id, stop = new AbortController();
        all.hold(id, e); stops.set(id, stop);
        void jobs.run<ExaminationEvent, unknown>("examination", id, (send) => examine(e, output, send, { ai: repairs, fresh: repairs || fresh === true, signal: stop.signal, ...(sitesFolder && {sitesFolder}), ...(memory && { memory }) }))
          .catch((error: Error) => { Object.assign(e, { status: "error", summary: "The project could not be examined", error: error.message }); }).finally(() => { stops.delete(id); all.release(id); });
        json(res, 202, { examination_id: id });
      },
      "POST survey": async (req, res) => {
        const { folder } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        const { survey } = await import("./survey.ts");
        json(res, 200, await survey(path));
      },
      // Joined cross-file context: who imports whom, blast radius, orphans, cycles, hubs — built only from real
      // import statements (read-only, nothing runs). The intelligence that lets critique rank by impact.
      "POST context": async (req, res) => {
        const { folder } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        const { contextGraph } = await import("./context-graph.ts");
        json(res, 200, await contextGraph(path));
      },
      // Scan recent git history for secrets that were ever committed (values are masked, never returned raw).
      "POST secrets": async (req, res) => {
        const { folder, max_commits } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        const { scanHistory } = await import("./secret-history.ts");
        const max = typeof max_commits === "number" && max_commits > 0 && max_commits <= 2000 ? max_commits : 300;
        json(res, 200, scanHistory(path, max));
      },
      // Trace a check failure back to the commit where it started failing (opt-in; it runs the check across recent commits).
      "POST bisect": async (req, res) => {
        const { folder, max_commits } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        const { bestCheck } = await import("./check-command.ts");
        const check = bestCheck(path);
        if (!check) throw new RequestError(400, "no_check", "This project ships no test or build command to trace");
        jobs.assertFree();
        const { findBreakingCommit } = await import("./bisect.ts");
        const max = typeof max_commits === "number" && max_commits > 0 && max_commits <= 40 ? max_commits : 12;
        const out = await jobs.run("bisect" as never, path, () => findBreakingCommit(path, check.command, check.cwd, max));
        json(res, 200, { check: check.command, ...out });
      },
      // Live watch: open a running local page and stream what happens (console errors, failed requests...) as Server-Sent Events.
      "GET observe": async (req, res) => {
        const url = new URL(req.url ?? "", "http://x").searchParams.get("url") ?? "";
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        const send = (e: unknown) => res.write(`data: ${JSON.stringify(e)}\n\n`);
        const stop = new AbortController();
        req.on("close", () => stop.abort());
        const { watchPage } = await import("./observe.ts");
        try { await watchPage(url, send, stop.signal); } catch (e) { send({ at: new Date().toISOString(), kind: "error", message: (e as Error).message }); }
        res.end();
      },
      // Live watch the files of a connected project: on each change, re-check that one file and stream line-level
      // findings (static, AI-free). Validates the folder BEFORE opening the stream so a bad path is a 400, not a 200.
      "GET live": async (req, res) => {
        const folder = new URL(req.url ?? "", "http://x").searchParams.get("folder")?.trim() ?? "";
        const path = folder && isAbsolute(folder) ? await realpath(folder).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        const stop = new AbortController();
        req.on("close", () => stop.abort());
        const { watchProject } = await import("./live.ts");
        watchProject(path, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`), stop.signal);
      },
      // A reviewed cleanup plan from the companion's clutter/duplicates — nothing is selected or removed here.
      // The plan is persisted with a content fingerprint of every candidate and identified by plan_id.
      "POST cleanup/plan": async (req, res) => {
        const { folder } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        const { survey } = await import("./survey.ts"); const { cleanupPlan } = await import("./cleanup.ts");
        json(res, 200, await cleanupPlan(path, await survey(path), output));
      },
      // Move the user-approved paths to the project trash (reversible). The exact approved plan is loaded by
      // plan_id and each file re-checked against its fingerprint, so a file swapped after /plan is refused.
      "POST cleanup/apply": async (req, res) => {
        const { folder, plan_id, paths } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        if (typeof plan_id !== "string") throw new RequestError(400, "no_plan", "Send the plan_id of the approved plan");
        if (!Array.isArray(paths) || !paths.every((p) => typeof p === "string") || !paths.length) throw new RequestError(400, "no_paths", "Send the paths the user approved to move to trash");
        // Reserve the single-flight slot: moving files must not race a running examination/health/site that
        // reads the same folder, nor a second cleanup. assertFree() inside run() makes it mutually exclusive.
        const { applyCleanup } = await import("./cleanup.ts");
        json(res, 200, await jobs.run("cleanup", path, () => applyCleanup(path, plan_id, paths as string[], output)));
      },
      // Restore trashed items to their original paths (refuses an occupied target). Lists trash with GET.
      "POST cleanup/restore": async (req, res) => {
        const { folder, plan_id, paths } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        if (typeof plan_id !== "string" || !Array.isArray(paths) || !paths.length) throw new RequestError(400, "no_paths", "Send the plan_id and the original paths to restore");
        const { restoreCleanup } = await import("./cleanup.ts");
        json(res, 200, await jobs.run("cleanup", path, () => restoreCleanup(path, plan_id, paths as string[])));
      },
      "POST cleanup/trash": async (req, res) => {
        const { folder } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        const { trashContents } = await import("./cleanup.ts");
        json(res, 200, { trash: await trashContents(path) });
      },
      // Classify a command so the UI can show its risk and the exact text before anything runs.
      "POST command/classify": async (req, res) => {
        const { command, shell } = await readBody(req);
        if (typeof command !== "string" || !command.trim()) throw new RequestError(400, "no_command", "Send the command to classify");
        const { classifyCommand } = await import("./command.ts");
        json(res, 200, classifyCommand(command, shell === "bash" ? "bash" : "powershell"));
      },
      // Run a command. Read commands run in a copy. A write command runs only when approved:true (dangerous ones never run).
      "POST command/run": async (req, res) => {
        const { folder, command, shell, approved } = await readBody(req);
        const path = typeof folder === "string" && isAbsolute(folder.trim()) ? await realpath(folder.trim()).catch(() => null) : null;
        if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", "Give the full path of an existing project folder");
        if (typeof command !== "string" || !command.trim()) throw new RequestError(400, "no_command", "Send the command to run");
        const { classifyCommand, runReadCommand, runApprovedWrite } = await import("./command.ts");
        const plan = classifyCommand(command, shell === "bash" ? "bash" : "powershell");
        if (!plan.allowed) throw new RequestError(400, "refused", plan.reason);
        jobs.assertFree();
        if (plan.risk === "read") { json(res, 200, { plan, result: await runReadCommand(path, plan) }); return; }
        if (approved !== true) { json(res, 200, { plan, result: null, needs_approval: true }); return; }
        json(res, 200, { plan, result: await runApprovedWrite(path, plan, output) });
      },
      "GET examinations": async (_req, res) => json(res, 200, (await all.list()).map(({ examination_id, folder, project, status, verdict, summary, started_at }): ExaminationListItem => ({ examination_id, folder, project, status, verdict, summary, started_at }))),
      "POST examinations/:id/problems/:pid/website": async (req, res, [id, pid]) => {
        if ((await readBody(req)).allow_runs !== true) throw new RequestError(400,"needs_permission","Allow the project to run in a copy first.");
        const e = await load(id!);
        if (await existing(e.folder) !== e.folder) throw new RequestError(400,"folder_changed","The project folder changed. Check it again.");
        const next = newId();
        await jobs.run<SiteEvent,void>("site", next, send =>
          recheckWebsite(e,pid!,next,sites,sitesFolder,send,()=>json(res,202,{site_check_id:next})));
      },
      "GET examinations/:id": async (_req, res, [id]) => { const e = await reportWithLinks(await load(id!)); json(res, 200, jobs.isRunning("examination", id!) ? { ...e, status: "running" } : e); },
      "GET examinations/:id/events": async (req, res, [id]) => { const e = await load(id!); jobs.stream("examination", id!, req, res, { type: "done", step: e.summary, at: e.finished_at ?? e.started_at } as ExaminationEvent); },
      // Report-scoped chat: a grounded answer about THIS examination, streamed. Opt-in (off without a key);
      // uses only the report's own findings and cites their ids. Validates the report before opening the stream.
      "GET examinations/:id/chat": async (req, res, [id]) => {
        const e = await load(id!);
        const q = new URL(req.url ?? "", "http://x").searchParams.get("q")?.trim() ?? "";
        if (!q) throw new RequestError(400, "no_question", "Add ?q= with your question about this report");
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        const stop = new AbortController();
        req.on("close", () => stop.abort());
        const { reportChat } = await import("../team/report-chat.ts");
        await reportChat(e, q, (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`), stop.signal);
        res.end();
      },
      "POST examinations/:id/problems/:pid/apply": async (req, res, [id, pid]) => {
        const e = await load(id!), { plan_id, into_new_folder } = await readBody(req);
        if (typeof plan_id !== "string") throw new RequestError(400, "not_approved", "Send the plan_id of the proven fix");
        jobs.assertFree();
        const result = await jobs.run<ExaminationEvent, AppliedFix>("examination", id!, () => applyRepair(e, pid!, plan_id, output, into_new_folder === true));
        if (result.status !== "applied") { json(res, 200, result); return; }
        // A fresh full report, so the user sees the fix in context.
        const next = newExamination(result.folder ?? e.folder, e.runs), stop = new AbortController();
        const outcome: RepairResult = {
          kind: "applied", source: e.examination_id, report: next.examination_id, original: e.folder,
          folder: next.folder, problem: pid!, title: e.problems.find(p => p.id === pid)?.title ?? result.file,
          file: result.file, at: result.finished_at, behavior:result.behavior,
        };
        next.repair_result = outcome;
        all.hold(next.examination_id, next); stops.set(next.examination_id, stop);
        void jobs.run("examination", next.examination_id, (send) => examine(next, output, send, { signal: stop.signal, ...(sitesFolder && {sitesFolder}), ...(memory && { memory }), fresh: true })).catch(() => {}).finally(() => { stops.delete(next.examination_id); all.release(next.examination_id); });
        // An unavailable history link must never turn an applied change into a retry.
        await writeFile(all.path(e.examination_id, "last-repair.json"), JSON.stringify(outcome)).catch(() => {});
        json(res, 200, { examination_id: next.examination_id, folder: next.folder, applied: result });
      },
      "POST examinations/:id/fixes": async (req, res, [id]) => {
        const e = await load(id!), { step_id, problem_id, file, before, after } = await readBody(req);
        for (const [k, v] of Object.entries({ step_id, problem_id, file, before, after })) if (typeof v !== "string" || !v) throw new RequestError(400, "bad_change", `${k} is missing`);
        jobs.assertFree();
        const plan = await jobs.run("examination", id!, () => verifyFix(e, { step_id, problem_id, file, before, after } as never, output));
        json(res, 200, plan);
      },
      "POST examinations/:id/fixes/:fid/apply": async (req, res, [id, fid]) => {
        const e = await load(id!), { plan_id } = await readBody(req);
        if (typeof plan_id !== "string") throw new RequestError(400, "not_approved", "Send the plan_id of the prepared fix");
        jobs.assertFree();
        json(res, 200, await jobs.run("examination", id!, () => applyFix(e, fid!, plan_id, output)));
      },
      "POST examinations/:id/fixes/:fid/undo": async (req, res, [id, fid]) => { const e = await load(id!); await readBody(req); json(res, 200, await undoFix(e, fid!, output)); },
      "POST examinations/:id/problems/:pid/undo": async (req, res, [id, pid]) => {
        const e = await load(id!), { folder } = await readBody(req);
        if (folder !== undefined && typeof folder !== "string") throw new RequestError(400, "bad_folder", "folder must be a string or omitted");
        const undone = await undoRepair(e, pid!, output, folder);
        // Both reports named this change as applied. After an undo that is no longer true.
        const link = all.path(e.examination_id, "last-repair.json"), saved = await readFile(link, "utf8").then((x) => JSON.parse(x) as RepairResult, () => null);
        if (saved && saved.problem === pid && saved.folder === (folder ?? e.folder)) {
          await writeFile(all.path(saved.report, "repair-result.json"), JSON.stringify({ ...saved, undone: undone.finished_at })).catch(() => {});
          await rm(link, { force: true });
        }
        json(res, 200, undone);
      },
      "POST examinations/:id/stop": async (req, res, [id]) => { await readBody(req); await load(id!); const s = stops.get(id!); if (!s) throw new RequestError(409, "not_running", "This examination is not running"); s.abort(); json(res, 200, {}); },
    },
  };
}
