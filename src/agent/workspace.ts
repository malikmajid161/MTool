/**
 * Connected folders. A folder is examined when it is connected, and again by itself after a big change.
 * Several folders can be connected; their examinations run one after the other, because an examination
 * already uses a browser, a compiler and the project's tests, and two at once disturb each other.
 */
import { watch, type FSWatcher } from "node:fs";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Examination } from "../../contracts/examination.ts";
import type { ChangeSet, ConnectedFolder, WorkspaceEvent } from "../../contracts/workspace.ts";
import { bigChange, difference, isIgnored, isWatched, snapshot, type Snapshot } from "./big-change.ts";

export interface StartRequest { folder: string; allow_runs: boolean; signal: AbortSignal; /** Await this when the turn has come, before the first file is read. */ started: (id: string) => Promise<void>; step: (text: string, shot?: string) => void }
/** An examination that Mtool started by itself has ended. */
export interface Finished { folder: string; project: string; reason: string; report: Examination | null; error: string | null }
export interface WorkspaceOptions {
  /** Where the connected folders are remembered. Without it they are forgotten when Mtool stops. */
  store?: string;
  /** Changes when Mtool's checks change, so results of older checks are renewed. */
  rules?: string;
  finished?: (f: Finished) => void;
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

interface Saved { version: 1; state: ConnectedFolder; rules: string; seen: [string, string][] | null }
interface Entry { state: ConnectedFolder; stop: AbortController; watcher?: FSWatcher; timer?: NodeJS.Timeout; firstEvent: number; seen: Snapshot; finishedAt: number; busy: boolean; examined: boolean; /** Disconnected by the person, so it must not be remembered. */ gone: boolean; saving: Promise<void>; again: string | null }
const STARTED = "Started by you";
const NONE: ChangeSet = { added: 0, changed: 0, deleted: 0, files: [] };

export class Workspace {
  #entries = new Map<string, Entry>();
  #listeners = new Set<(e: WorkspaceEvent) => void>();
  #o: Required<Omit<WorkspaceOptions, "store" | "finished">> & Pick<WorkspaceOptions, "store" | "finished">;
  #notifications = true;
  #closed = false;
  #removing = new Set<Promise<void>>();
  /** Settles when the remembered folders are back. */
  readonly ready: Promise<void>;
  constructor(options: WorkspaceOptions) {
    this.#o = { settle_ms: 3_000, longest_wait_ms: 120_000, rest_ms: 30_000, rules: "", ...options };
    this.ready = this.#restore().catch((e: Error) => console.error(`[mtool] connected folders could not be read: ${e.message}`));
  }

  get notifications() { return this.#notifications; }
  async setNotifications(on: boolean) {
    this.#notifications = on;
    this.#send({ kind: "notifications", at: new Date().toISOString(), on });
    if (this.#o.store) await this.#write("settings.json", { notifications: on });
  }

  folders(): ConnectedFolder[] { return [...this.#entries.values()].map((x) => structuredClone(x.state)); }

  /** Sends the present state first, then every change. Returns the function that ends it. */
  listen(send: (e: WorkspaceEvent) => void): () => void {
    send({ kind: "snapshot", at: new Date().toISOString(), folders: this.folders(), notifications: this.#notifications });
    this.#listeners.add(send);
    return () => { this.#listeners.delete(send); };
  }

  /** `folder` is a real, existing folder. Connecting it again only updates the permission and examines it anew. */
  connect(folder: string, allow_runs: boolean): ConnectedFolder {
    let x = this.#entries.get(folder);
    if (x) { x.state.allow_runs = allow_runs; if (!x.watcher) this.#watch(x); void this.#examine(x, STARTED); return structuredClone(x.state); }
    x = this.#entry({ folder, project: basename(folder) || folder, allow_runs, status: "queued", reason: "Folder connected", step: null, examination_id: null, summary: null, problems: null, pending: NONE, message: null, examinations: 0 });
    this.#watch(x);
    this.#save(x);
    void this.#examine(x, "Folder connected");
    return structuredClone(x.state);
  }

  #entry(state: ConnectedFolder): Entry {
    const x: Entry = { state, stop: new AbortController(), firstEvent: 0, seen: new Map(), finishedAt: 0, busy: false, examined: false, gone: false, saving: Promise.resolve(), again: null };
    this.#entries.set(state.folder, x);
    return x;
  }

  async #write(name: string, value: unknown) {
    const path = join(this.#o.store!, name);
    await mkdir(this.#o.store!, { recursive: true });
    await writeFile(`${path}.new`, JSON.stringify(value));
    await rename(`${path}.new`, path);
  }
  #name = (folder: string) => `${createHash("sha256").update(folder).digest("hex").slice(0, 16)}.json`;
  /** One write after the other for each folder, and never after it was disconnected. */
  #save(x: Entry) {
    if (!this.#o.store) return;
    x.saving = x.saving.then(async () => {
      if (x.gone) return;
      await this.#write(this.#name(x.state.folder), { version: 1, state: x.state, rules: this.#o.rules, seen: x.examined ? [...x.seen] : null } satisfies Saved);
    }).catch((e: Error) => console.error(`[mtool] ${x.state.project} could not be remembered: ${e.message}`));
  }
  async #restore() {
    const store = this.#o.store;
    if (!store) return;
    for (const name of (await readdir(store).catch(() => [] as string[])).sort()) {
      const saved = await readFile(join(store, name), "utf8").then(JSON.parse).catch(() => null);
      if (name === "settings.json") { this.#notifications = saved?.notifications !== false; continue; }
      const s = saved as Saved | null, folder = s?.state?.folder;
      // A file that is damaged, or that belongs to another folder, is left alone.
      if (s?.version !== 1 || typeof folder !== "string" || name !== this.#name(folder) || this.#closed || this.#entries.has(folder) || this.#entries.size >= MOST_FOLDERS) continue;
      const x = this.#entry({ ...s.state, allow_runs: s.state.allow_runs === true, status: "watching", step: null, message: null });
      if (!(await stat(folder).catch(() => null))?.isDirectory()) { this.#update(x, { status: "error", message: "This folder was not found. Connect its drive and select Check now, or disconnect it." }); continue; }
      this.#watch(x);
      if (s.seen && s.rules === this.#o.rules) { x.seen = new Map(s.seen); x.examined = true; this.#update(x, {}); void this.#look(x); }
      else void this.#examine(x, s.seen ? "Mtool's checks were updated" : "Continued after a restart");
    }
  }

  remove(folder: string): boolean {
    const x = this.#entries.get(folder);
    if (!x) return false;
    this.#end(x);
    x.gone = true;
    if (this.#o.store) {
      // Connected again in the meantime? Then the file belongs to the new entry.
      const work = x.saving.then(() => { if (!this.#entries.has(folder)) return rm(join(this.#o.store!, this.#name(folder)), { force: true }); }).catch((e: Error) => console.error(`[mtool] ${e.message}`)).finally(() => this.#removing.delete(work));
      this.#removing.add(work);
    }
    this.#send({ kind: "removed", at: new Date().toISOString(), folder });
    return true;
  }

  #end(x: Entry) { this.#entries.delete(x.state.folder); x.stop.abort(); clearTimeout(x.timer); x.watcher?.close(); }
  /** Stops all work. The folders stay remembered. */
  async close() {
    this.#closed = true;
    const all = [...this.#entries.values()];
    for (const x of all) this.#end(x);
    this.#listeners.clear();
    await Promise.all([...all.map((x) => x.saving), ...this.#removing]);
  }

  #send(e: WorkspaceEvent) { for (const send of [...this.#listeners]) send(e); }
  #update(x: Entry, change: Partial<ConnectedFolder>) {
    Object.assign(x.state, change);
    if (!x.stop.signal.aborted) this.#send({ kind: "folder", at: new Date().toISOString(), state: structuredClone(x.state) });
  }

  #watch(x: Entry) {
    const lost = (e: Error) => { x.watcher?.close(); x.watcher = undefined; this.#update(x, { message: `Changes are no longer noticed: ${e.message}. Select Check now to start again.`, ...(!x.busy && { status: "error" as const }) }); };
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
    let failed: string | null = null, seen: Snapshot | undefined, report: Examination | null = null;
    try {
      const e = await this.#o.examine({
        folder: x.state.folder, allow_runs: x.state.allow_runs, signal: x.stop.signal,
        started: async (id) => {
          // Taken before the first file is read, so a change during the examination counts for the next look.
          this.#update(x, { status: "running", examination_id: id, step: "Listing the files" });
          seen = await snapshot(x.state.folder);
          this.#update(x, { pending: NONE });
        },
        step: (step, shot) => { x.state.step = step; if (!x.stop.signal.aborted) this.#send({ kind: "step", at: new Date().toISOString(), folder: x.state.folder, step, ...(shot && { shot }) }); },
      });
      report = e;
      if (e.status === "error") failed = e.error ?? e.summary;
      this.#update(x, { summary: e.summary, problems: e.status === "error" ? null : e.problems.length, examinations: x.state.examinations + 1 });
    } catch (e) { failed = (e as Error).message; }
    x.busy = false; x.finishedAt = Date.now();
    if (x.stop.signal.aborted) return;
    if (seen) x.seen = seen;
    // A stopped or failed examination did not see everything, so a restart begins it again.
    x.examined = report?.status === "finished";
    this.#update(x, { status: failed ? "error" : "watching", step: null, ...(failed && { message: failed }) });
    this.#save(x);
    if (reason !== STARTED) this.#o.finished?.({ folder: x.state.folder, project: x.state.project, reason, report: failed ? null : report, error: failed });
    const again = x.again; x.again = null;
    if (again) { await this.#examine(x, again); return; }
    if (seen) this.#plan(x);
  }
}
