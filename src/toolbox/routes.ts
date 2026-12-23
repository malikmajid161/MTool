import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join } from "node:path";
import type { ToolEvent, ToolRun, ToolRunListItem } from "../../contracts/toolbox.ts";
import { RequestError } from "../errors.ts";
import type { Jobs } from "../jobs.ts";
import { ID, Store } from "../store.ts";
import { listChecks, loadCheck, parseCheck, saveCheck } from "./checks.ts";
import { describeTools, findTool } from "./registry.ts";
import { newRun, readInputs, Toolbox } from "./run.ts";
import { Sessions } from "./sessions.ts";

type Handler = (req: IncomingMessage, res: ServerResponse, p: string[]) => Promise<void> | void;
interface Tools { json: (res: ServerResponse, status: number, body: unknown) => void; readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>; sameProject: (id: unknown) => void; jobs: Jobs }
const TYPES: Record<string, string> = { ".png": "image/png", ".json": "application/json", ".xml": "application/xml" };

export function toolboxRoutes(project: string, output: string, { json, readBody, sameProject, jobs }: Tools): { routes: Record<string, Handler>; close: () => Promise<void> } {
  const folder = join(output, "tool-runs"), runs = new Store<ToolRun>(folder, "run.json"), sessions = new Sessions(), box = new Toolbox(project, folder, sessions);
  const missing = (what: string) => new RequestError(404, "not_found", `No such ${what}`);
  const toolOf = (id: string) => { const t = findTool(id); if (!t) throw missing("tool"); return t; };
  const start = (res: ServerResponse, run: ToolRun, work: (send: (e: ToolEvent) => void) => Promise<unknown>) => {
    jobs.assertFree();
    runs.hold(run.run_id, run);
    void jobs.run<ToolEvent, unknown>("tool", run.run_id, work).catch((e: Error) => { Object.assign(run, { status: "error", summary: "This could not finish", error: e.message }); console.error(`Tool run ${run.run_id} failed: ${e.message}`); }).finally(() => runs.release(run.run_id));
    json(res, 202, { run_id: run.run_id });
  };
  const load = async (id: string) => {
    const run = await runs.load(id);
    if (!run) throw missing("tool run");
    // Its server ends with Mtool, and the user can have stopped it.
    if (run.session && !sessions.list.some((s) => s.session_id === run.session!.session_id)) return { ...run, session: null };
    return jobs.isRunning("tool", id) ? { ...run, status: "running" as const } : run;
  };

  const routes: Record<string, Handler> = {
    "GET toolbox": async (_req, res) => json(res, 200, await describeTools(project)),
    "POST toolbox/:id/install": async (req, res, [id]) => {
      sameProject((await readBody(req)).project_id);
      const tool = toolOf(id!);
      if (!tool.needs || !("packages" in tool.needs)) throw new RequestError(400, "not_installable", `${tool.name} is not installed by Mtool`);
      const run = newRun(tool, `Install ${tool.name}`);
      start(res, run, (send) => box.install(tool, run, send));
    },
    "POST toolbox/:id/runs": async (req, res, [id]) => {
      const { inputs, title, project_id } = await readBody(req);
      sameProject(project_id);
      const tool = toolOf(id!), values = readInputs(tool, inputs), info = (await describeTools(project)).find((t) => t.id === tool.id)!;
      if (info.state !== "ready") throw new RequestError(409, info.state, info.message);
      const run = newRun(tool, typeof title === "string" && title.trim() ? title.trim().slice(0, 100) : tool.name);
      start(res, run, (send) => box.run(tool, run, values, send));
    },
    "GET tool-runs": async (_req, res) => json(res, 200, (await runs.list()).map(({ run_id, tool_id, tool_name, title, status, outcome, summary, started_at, duration_ms }): ToolRunListItem => ({ run_id, tool_id, tool_name, title, status, outcome, summary, started_at, duration_ms }))),
    "GET tool-runs/:id": async (_req, res, [id]) => json(res, 200, await load(id!)),
    "GET tool-runs/:id/events": async (req, res, [id]) => { const r = await load(id!); jobs.stream("tool", id!, req, res, { type: "done", step: r.summary, at: r.finished_at ?? r.started_at } as ToolEvent); },
    "GET tool-runs/:id/files/:name": async (_req, res, [id, name]) => {
      const run = await load(id!);
      if (!ID.test(id!) || !run.files.includes(name!) || /[\\/]/.test(name!)) throw missing("file");
      const data = await readFile(join(folder, id!, name!)).catch(() => { throw missing("file"); });
      res.writeHead(200, { "Content-Type": TYPES[extname(name!)] ?? "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", ...(extname(name!) !== ".png" && { "Content-Disposition": `attachment; filename="${name!.replace(/[^\w.-]/g, "_")}"` }) });
      res.end(data);
    },
    "GET tool-sessions": (_req, res) => json(res, 200, sessions.list),
    "POST tool-sessions/:id/stop": async (req, res, [id]) => { await readBody(req); if (!(await sessions.stop(id!))) throw missing("running server"); json(res, 200, {}); },

    "GET project-checks": async (_req, res) => json(res, 200, await listChecks(project)),
    "POST project-checks": async (req, res) => { const body = await readBody(req); sameProject(body.project_id); json(res, 201, await saveCheck(project, parseCheck(body), false)); },
    "PUT project-checks/:id": async (req, res, [id]) => { const body = await readBody(req); sameProject(body.project_id); if (!(await loadCheck(project, id!).catch(() => true))) throw missing("project check"); json(res, 200, await saveCheck(project, parseCheck(body, id!), true)); },
    "POST project-checks/:id/runs": async (req, res, [id]) => {
      sameProject((await readBody(req)).project_id);
      const check = await loadCheck(project, id!);
      if (!check) throw missing("project check");
      const run = newRun({ id: "project-check", name: "Project check" }, check.name);
      start(res, run, (send) => box.runCheck(check, run, send));
    },
  };
  return { routes, close: () => sessions.stopAll() };
}
