/**
 * Connected folders. A folder is examined when it is connected, and again by itself after a big change.
 * Several folders can be connected; their examinations run one after the other, because an examination
 * already uses a browser, a compiler and the project's tests, and two at once disturb each other.
 */
import { watch, type FSWatcher } from "node:fs";
import { basename } from "node:path";
import type { Examination } from "../../contracts/examination.ts";
import type { ChangeSet, ConnectedFolder, WorkspaceEvent } from "../../contracts/workspace.ts";
import { bigChange, difference, isIgnored, isWatched, snapshot, type Snapshot } from "./big-change.ts";

export interface StartRequest { folder: string; allow_runs: boolean; signal: AbortSignal; /** Await this when the turn has come, before the first file is read. */ started: (id: string) => Promise<void>; step: (text: string) => void }
export interface WorkspaceOptions {
  /** Waits for its turn, examines the folder and returns the finished report. */
  examine: (request: StartRequest) => Promise<Examination>;
  /** The folder must be quiet this long, so copying 500 files starts one examination and not many. */
  settle_ms?: number;
  /** A folder that never becomes quiet is looked at anyway after this time. */
  longest_wait_ms?: number;
  /** Shortest time between the end of one examination and the next automatic one. */
  rest_ms?: number;
}
export const MOST_FOLDERS = 10;

interface Entry { state: ConnectedFolder; stop: AbortController; watcher?: FSWatcher; timer?: NodeJS.Timeout; firstEvent: number; seen: Snapshot; finishedAt: number; busy: boolean; again: string | null }
const NONE: ChangeSet = { added: 0, changed: 0, deleted: 0, files: [] };

export class Workspace {
  #entries = new Map<string, Entry>();
  #listeners = new Set<(e: WorkspaceEvent) => void>();
  #o: Required<WorkspaceOptions>;
  constructor(options: WorkspaceOptions) { this.#o = { settle_ms: 3_000, longest_wait_ms: 120_000, rest_ms: 30_000, ...options }; }

  folders(): ConnectedFolder[] { return [...this.#entries.values()].map((x) => structuredClone(x.state)); }

  /** Sends the present state first, then every change. Returns the function that ends it. */
  listen(send: (e: WorkspaceEvent) => void): () => void {
    send({ kind: "snapshot", at: new Date().toISOString(), folders: this.folders() });
    this.#listeners.add(send);
    return () => { this.#listeners.delete(send); };
  }

  /** `folder` is a real, existing folder. Connecting it again only updates the permission and examines it anew. */
  connect(folder: string, allow_runs: boolean): ConnectedFolder {
    let x = this.#entries.get(folder);
    if (x) { x.state.allow_runs = allow_runs; void this.#examine(x, "Started by you"); return structuredClone(x.state); }
    x = {
      state: { folder, project: basename(folder) || folder, allow_runs, status: "queued", reason: "Folder connected", step: null, examination_id: null, summary: null, problems: null, pending: NONE, message: null, examinations: 0 },
      stop: new AbortController(), firstEvent: 0, seen: new Map(), finishedAt: 0, busy: false, again: null,
    };
    this.#entries.set(folder, x);
    this.#watch(x);
    void this.#examine(x, "Folder connected");
    return structuredClone(x.state);
  }

  remove(folder: string): boolean {
    const x = this.#entries.get(folder);
    if (!x) return false;
    this.#entries.delete(folder);
    x.stop.abort(); clearTimeout(x.timer); x.watcher?.close();
    this.#send({ kind: "removed", at: new Date().toISOString(), folder });
    return true;
  }

  close() { for (const folder of [...this.#entries.keys()]) this.remove(folder); this.#listeners.clear(); }

  #send(e: WorkspaceEvent) { for (const send of [...this.#listeners]) send(e); }
  #update(x: Entry, change: Partial<ConnectedFolder>) {
    Object.assign(x.state, change);
    if (!x.stop.signal.aborted) this.#send({ kind: "folder", at: new Date().toISOString(), state: structuredClone(x.state) });
  }

  #watch(x: Entry) {
    const lost = (e: Error) => { x.watcher?.close(); this.#update(x, { message: `Changes are no longer noticed: ${e.message}. Connect the folder again.`, ...(!x.busy && { status: "error" as const }) }); };
    try {
      x.watcher = watch(x.state.folder, { recursive: true }, (_event, name) => {
        // Without a name the system merged many events into one, so look at the whole folder.
        const file = name ? String(name).replaceAll("\\", "/") : null;
        if (file && isIgnored(file)) return;
        // A new folder can arrive as one event without its files.
        if (file && /\.[^/.]+$/.test(file) && !isWatched(file)) return;
        this.#plan(x);
      });
      x.watcher.on("error", lost);
    } catch (e) { lost(e as Error); }
  }

  #plan(x: Entry, least = 0) {
    if (x.stop.signal.aborted) return;
    const now = Date.now();
    x.firstEvent ||= now;
    clearTimeout(x.timer);
    const quiet = Math.min(this.#o.settle_ms, Math.max(0, x.firstEvent + this.#o.longest_wait_ms - now));
    x.timer = setTimeout(() => { x.firstEvent = 0; void this.#look(x); }, Math.max(quiet, least));
  }

  async #look(x: Entry) {
    if (x.busy || x.stop.signal.aborted) return; // the end of the running examination looks again
    try {
      const d = difference(x.seen, await snapshot(x.state.folder)), reason = bigChange(d);
      if (x.busy || x.stop.signal.aborted) return;
      this.#update(x, { pending: { added: d.added, changed: d.changed, deleted: d.deleted, files: d.files } });
      if (!reason) return;
      const rest = x.finishedAt + this.#o.rest_ms - Date.now();
      if (rest > 0) this.#plan(x, rest); else await this.#examine(x, reason);
    } catch (e) { this.#update(x, { status: "error", message: `The folder could not be read: ${(e as Error).message}` }); }
  }

  async #examine(x: Entry, reason: string) {
    if (x.busy) { x.again = reason; return; }
    x.busy = true;
    clearTimeout(x.timer); x.firstEvent = 0;
    this.#update(x, { status: "queued", reason, step: null, message: null });
    let failed: string | null = null, seen: Snapshot | undefined;
    try {
      const e = await this.#o.examine({
        folder: x.state.folder, allow_runs: x.state.allow_runs, signal: x.stop.signal,
        started: async (id) => {
          // Taken before the first file is read, so a change during the examination counts for the next look.
          seen = await snapshot(x.state.folder);
          this.#update(x, { status: "running", examination_id: id, pending: NONE });
        },
        step: (step) => { x.state.step = step; if (!x.stop.signal.aborted) this.#send({ kind: "step", at: new Date().toISOString(), folder: x.state.folder, step }); },
      });
      if (e.status === "error") failed = e.error ?? e.summary;
      this.#update(x, { summary: e.summary, problems: e.status === "error" ? null : e.problems.length, examinations: x.state.examinations + 1 });
    } catch (e) { failed = (e as Error).message; }
    x.busy = false; x.finishedAt = Date.now();
    if (seen) x.seen = seen;
    if (x.stop.signal.aborted) return;
    this.#update(x, { status: failed ? "error" : "watching", step: null, ...(failed && { message: failed }) });
    const again = x.again; x.again = null;
    if (again) { await this.#examine(x, again); return; }
    if (seen) this.#plan(x);
  }
}
