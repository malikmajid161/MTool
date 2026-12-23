import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { FolderList, KnownProject, ProjectInspection, SetupEvent } from "../../contracts/setup.ts";
import { RequestError } from "../errors.ts";
import type { Jobs } from "../jobs.ts";
import { parseManifest } from "../manifest.ts";
import { MANIFEST, projectId } from "../project.ts";
import { detect } from "./detect.ts";
import { initProject } from "./init.ts";
import { findProjects } from "./search.ts";
import { SetupTalk } from "./setup.ts";

type Handler = (req: IncomingMessage, res: ServerResponse, p: string[]) => Promise<void> | void;
interface Tools { json: (res: ServerResponse, status: number, body: unknown) => void; readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>; jobs: Jobs }
export interface SetupOptions { project: string; list: string; open: ((folder: string) => void) | undefined; init?: typeof initProject | undefined }
interface Saved { folder: string; last_opened: string }
const MOST = 20;
/** The folder itself is a project, so its own reason matters more than what lies below. */
const isOne = (problem: string) => !/has no package\.json/.test(problem);

async function folderOf(value: unknown): Promise<string> {
  if (typeof value !== "string" || !isAbsolute(value.trim())) throw new RequestError(400, "invalid_folder", "Give the full path of the project folder");
  const path = await realpath(value.trim()).catch(() => null);
  if (!path || !(await stat(path)).isDirectory()) throw new RequestError(400, "invalid_folder", `The folder ${value} does not exist`);
  return path;
}
const nameOf = async (folder: string): Promise<{ name: string; ready: boolean; problem: string | null }> => {
  const text = await readFile(join(folder, MANIFEST), "utf8").catch(() => null);
  if (text === null) return { name: basename(folder), ready: false, problem: null };
  try { return { name: parseManifest(text).name, ready: true, problem: null }; } catch (e) { return { name: basename(folder), ready: false, problem: (e as Error).message }; }
};

export function setupRoutes({ project, list, open, init }: SetupOptions, { json, readBody, jobs }: Tools): Record<string, Handler> {
  const talks = new Map<string, SetupTalk>();
  const saved = async () => { try { return (JSON.parse(await readFile(list, "utf8")) as Saved[]).filter((s) => typeof s?.folder === "string"); } catch { return []; } };
  const remember = async (folder: string) => { await mkdir(dirname(list), { recursive: true }); await writeFile(list, JSON.stringify([{ folder, last_opened: new Date().toISOString() }, ...(await saved()).filter((s) => projectId(s.folder) !== projectId(folder))].slice(0, MOST), null, 2)); };
  const talkOf = (id: string) => { const t = talks.get(id); if (!t) throw new RequestError(404, "not_found", "No such setup"); return t; };

  return {
    "GET projects": async (_req, res) => {
      const all = await saved();
      if (!all.some((s) => projectId(s.folder) === projectId(project))) all.unshift({ folder: project, last_opened: new Date().toISOString() });
      json(res, 200, await Promise.all(all.filter((s) => existsSync(s.folder)).map(async ({ folder, last_opened }): Promise<KnownProject> => { const { name, ready } = await nameOf(folder); return { folder, name, ready, last_opened, project_id: projectId(folder), current: projectId(folder) === projectId(project) }; })));
    },
    /** Names of folders only, so that a person can choose one. A web page cannot learn the full path of a folder by itself. */
    "GET folders": async (req, res) => {
      const path = await folderOf(new URL(req.url!, "http://localhost").searchParams.get("path") || homedir());
      const names = (await readdir(path, { withFileTypes: true }).catch(() => { throw new RequestError(400, "invalid_folder", "This folder cannot be read"); })).filter((d) => d.isDirectory() && !/^(\.|\$|node_modules$)/.test(d.name)).map((d) => d.name).sort((a, b) => a.localeCompare(b)).slice(0, 500);
      json(res, 200, { path, parent: dirname(path) === path ? null : dirname(path), folders: names.map((name) => ({ name, path: join(path, name), is_project: existsSync(join(path, name, "package.json")) || existsSync(join(path, name, "requirements.txt")) || existsSync(join(path, name, "pyproject.toml")) || existsSync(join(path, name, MANIFEST)) })) } satisfies FolderList);
    },
    "POST projects/inspect": async (req, res) => {
      const folder = await folderOf((await readBody(req)).folder), { name, ready, problem } = await nameOf(folder);
      const found = await detect(folder).catch((e: Error) => e);
      if (found instanceof Error && !ready && !problem) {
        const projects = await findProjects(folder), good = projects.filter((p) => !p.problem).length;
        if (projects.length) return json(res, 200, { folder, name, project_id: projectId(folder), ready, commands: null, disabled: [], notes: [], projects, problem: isOne(found.message) ? found.message : good ? `This folder holds ${projects.length} ${projects.length === 1 ? "project" : "projects"}. Choose one` : `None of the ${projects.length} projects in this folder can be traced. The reason stands at each` } satisfies ProjectInspection);
      }
      json(res, 200, { folder, project_id: projectId(folder), ready, ...(found instanceof Error ? { name, commands: null, disabled: [], notes: [], problem: ready ? null : problem ?? found.message } : { name: ready ? name : found.name, commands: [...found.setup_sql.map((f) => `SQL file ${f}`), ...found.setup.map((c) => c.join(" ")), found.start.join(" "), ...(found.page ? [found.page.start.join(" ")] : [])], disabled: found.disabled, notes: found.notes, problem }) } satisfies ProjectInspection);
    },
    "POST projects/open": async (req, res) => {
      const folder = await folderOf((await readBody(req)).folder), { ready, problem } = await nameOf(folder);
      if (!ready) throw new RequestError(400, "not_set_up", problem ?? "This project is not set up yet. Start its setup first");
      jobs.assertFree();
      if (projectId(folder) !== projectId(project) && !open) throw new RequestError(400, "cannot_switch", "Start Mtool with npm start to switch projects");
      await remember(folder);
      json(res, 202, { project_id: projectId(folder) });
      if (projectId(folder) !== projectId(project)) res.once("close", () => open!(folder));
    },
    "POST setups": async (req, res) => {
      const folder = await folderOf((await readBody(req)).folder);
      jobs.assertFree();
      const talk = new SetupTalk(folder);
      talks.set(talk.setup.setup_id, talk);
      void jobs.run<SetupEvent, void>("setup", talk.setup.setup_id, (send) => talk.run(send, async (f, d) => { const manifest = await (init ?? initProject)(f, d); if (manifest) await remember(folder); return manifest; })).catch((e: Error) => console.error(`Setup failed: ${e.message}`));
      json(res, 202, { setup_id: talk.setup.setup_id });
    },
    "GET setups/:id": (_req, res, [id]) => json(res, 200, talkOf(id!).setup),
    "GET setups/:id/events": (req, res, [id]) => { const { setup } = talkOf(id!); jobs.stream("setup", id!, req, res, { type: "done", step: setup.status, at: new Date().toISOString() } as SetupEvent); },
    "POST setups/:id/answer": async (req, res, [id]) => { const { question_id, answer } = await readBody(req); talkOf(id!).answer(question_id, answer); json(res, 200, {}); },
    "POST setups/:id/stop": async (req, res, [id]) => { await readBody(req); talkOf(id!).stop(); json(res, 200, {}); },
  };
}
