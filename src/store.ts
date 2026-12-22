import { randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export const ID = /^\d{14}-[0-9a-f]{6}$/;
/** Sorts by start time as text. */
export const newId = () => `${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
const LIST_LIMIT = 100;

/** Finished results live on disk. The running one lives in memory until it is saved. */
export class Store<T extends { started_at: string }> {
  #folder: string;
  #file: string;
  #live = new Map<string, T>();
  constructor(folder: string, file: string) { this.#folder = folder; this.#file = file; }

  path(id: string, name: string) { return join(this.#folder, id, name); }
  hold(id: string, value: T) { this.#live.set(id, value); }
  release(id: string) { this.#live.delete(id); }

  async load(id: string): Promise<T | null> {
    if (!ID.test(id)) return null;
    const live = this.#live.get(id);
    if (live) return live;
    try { return JSON.parse(await readFile(this.path(id, this.#file), "utf8")) as T; } catch { return null; }
  }

  async list(): Promise<T[]> {
    const saved = (await readdir(this.#folder).catch(() => [])).filter((id) => ID.test(id)).sort().slice(-LIST_LIMIT);
    const all = await Promise.all([...new Set([...this.#live.keys(), ...saved])].map((id) => this.load(id)));
    return all.filter((x) => x !== null).sort((a, b) => b.started_at.localeCompare(a.started_at));
  }
}
