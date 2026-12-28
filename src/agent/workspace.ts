// A workspace is one or more project folders that Mtool watches together.
//
// The point of this layer: the moment a folder is connected, its full deep examination starts on
// its own — the developer does not press a button, and does not pick which tools run. Several folders
// can be held at once; they are examined one after another, never in parallel, because the examination
// already runs its own tools serially (a test, a browser and a compiler at the same time make a laptop
// unusable and the results unreliable), and running two whole projects at once would be the same mistake
// one level up. Every folder's progress is streamed with the folder it belongs to, so a caller can show
// each project's live state side by side.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { newExamination, examine } from "./examine.ts";
import type { Examination } from "../../contracts/examination.ts";

/** One thing that happened in the workspace, always tagged with the folder it concerns. */
export interface WorkspaceEvent {
  folder: string;
  project: string;
  /** added: the folder was connected and its examination is queued/starting.
   *  progress: a step of its examination is running (step carries the human text, incl. "— N files").
   *  done: its examination finished (found = how many problems). error: it could not be examined. */
  kind: "added" | "progress" | "done" | "error";
  step?: string;
  found?: number;
  message?: string;
  at: string;
}

export interface Workspace {
  /** Connect a folder. Its deep examination starts on its own; the returned promise resolves with the
   *  finished Examination. Folders added while one is running wait their turn (serial, by design). */
  add(folder: string, runs?: boolean): Promise<Examination>;
  /** The folders currently held, in the order they were added. */
  folders(): string[];
  /** The most recent finished (or in-progress) examination for a folder, if any. */
  latest(folder: string): Examination | undefined;
}

const now = () => new Date().toISOString();

export function createWorkspace(
  onEvent: (e: WorkspaceEvent) => void = () => {},
  options: { signal?: AbortSignal; ai?: boolean } = {},
): Workspace {
  const byFolder = new Map<string, Examination>();
  const order: string[] = [];
  let tail: Promise<unknown> = Promise.resolve(); // serialises examinations across folders

  const runOne = async (root: string, project: string, runs: boolean): Promise<Examination> => {
    if (options.signal?.aborted) {
      const e = newExamination(root, runs);
      e.status = "stopped"; e.error = "Stopped by you";
      byFolder.set(root, e);
      onEvent({ folder: root, project, kind: "error", message: "Stopped by you", at: now() });
      return e;
    }
    const e = newExamination(root, runs);
    byFolder.set(root, e);
    const scratch = await mkdtemp(join(tmpdir(), "mtool-ws-"));
    try {
      await examine(
        e,
        scratch,
        (ev) => onEvent({ folder: root, project, kind: ev.type === "done" ? "done" : "progress", step: ev.step, at: ev.at }),
        { signal: options.signal, ai: options.ai },
      );
      onEvent({ folder: root, project, kind: "done", found: e.problems.length, at: now() });
    } catch (error) {
      e.status = "error"; e.error = (error as Error).message;
      onEvent({ folder: root, project, kind: "error", message: (error as Error).message, at: now() });
    }
    return e;
  };

  return {
    folders: () => [...order],
    latest: (folder) => byFolder.get(resolve(folder)),
    add: (folder, runs = false) => {
      const root = resolve(folder);
      const project = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
      if (!order.includes(root)) order.push(root);
      onEvent({ folder: root, project, kind: "added", at: now() }); // auto-start: the work begins here, no button
      const run = tail.then(() => runOne(root, project, runs));
      tail = run.catch(() => {}); // keep the queue alive even if one folder fails
      return run;
    },
  };
}
