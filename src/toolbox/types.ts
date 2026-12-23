import type { HealthProblem } from "../../contracts/health.ts";
import type { Scalar } from "../../contracts/evidence.ts";
import type { ToolField, ToolGroup, ToolKind, ToolMetric, ToolTable } from "../../contracts/toolbox.ts";
import type { Part } from "../health/tools.ts";

/** What must exist before a tool can run. */
export type Need =
  | { type: "npm"; packages: Record<string, string> }
  | { type: "python"; packages: Record<string, string> }
  | { type: "program"; names: string[]; hint: string }
  | { type: "project"; find: (parts: Part[]) => boolean; hint: string };

export interface Found { problems: Omit<HealthProblem, "id">[]; metrics: ToolMetric[]; tables: ToolTable[]; text: string; files: string[] }
export interface Outcome extends Partial<Found> {
  outcome: "passed" | "failed" | "info";
  summary: string;
  /** Values that a later step can keep, by path. */
  values?: Record<string, Scalar>;
  /** Address of a server that stays open. */
  url?: string;
}

export interface Context {
  inputs: Record<string, string>;
  /** Folder of the tested project. */
  project: string;
  /** Folder for files of this run. */
  folder: string;
  say: (step: string) => void;
  /** Entry file of an installed npm tool. */
  npm: (name: string, file?: string) => string;
  /** Python of Mtool's own environment, or of the project when it has one. */
  python: string;
  /** true: "python" already has the packages of the project. */
  own_python?: boolean;
  /** Path of a program on this computer. */
  program: (name: string) => string;
  /** Starts a server that lives until the user stops it, and waits until it answers. */
  serve: (command: string[], url: string, options?: { cwd?: string; env?: Record<string, string>; ready?: string; seconds?: number }) => Promise<string>;
  /** Registers something that must be closed with the session. */
  onStop: (stop: () => Promise<void> | void) => void;
}

export interface Tool {
  id: string; number: number; name: string; group: ToolGroup; kind: ToolKind; what: string; docs: string;
  serves?: boolean;
  needs?: Need;
  fields: ToolField[];
  run: (c: Context) => Promise<Outcome>;
}

export const field = (name: string, label: string, o: Partial<Omit<ToolField, "name" | "label">> = {}): ToolField => ({ name, label, type: "text", required: false, default: "", options: [], help: "", ...o });
/** The user did something that the message explains. */
export class ToolError extends Error {}

const MAX_ROWS = 200;
export const cell = (v: unknown): Scalar => v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : typeof v === "bigint" ? String(v) : Buffer.isBuffer(v) || v instanceof Uint8Array ? `(${v.length} bytes)` : typeof v === "object" ? JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x)).slice(0, 500) : typeof v === "string" ? v.slice(0, 500) : (v as Scalar);
export const table = (title: string, columns: string[], rows: unknown[][]): ToolTable => ({ title, columns, rows: rows.slice(0, MAX_ROWS).map((r) => r.map(cell)), more: Math.max(0, rows.length - MAX_ROWS) });
export const objects = (title: string, list: Record<string, unknown>[]): ToolTable => { const columns = [...new Set(list.slice(0, 50).flatMap((o) => Object.keys(o)))]; return table(title, columns, list.map((o) => columns.map((c) => o[c]))); };
export const problem = (p: Partial<Omit<HealthProblem, "id">> & Pick<HealthProblem, "title" | "why" | "fix">): Omit<HealthProblem, "id"> => ({ area: "tests", severity: "problem", place: null, evidence: [], more_places: [], ...p });
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const isOwnComputer = (host: string) => /^(localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0|.+\.localhost)$/i.test(host);
export function address(text: string | undefined, name = "Address"): URL {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(text ?? "") ? text! : `http://${text}`); } catch { throw new ToolError(`${name} is not a valid address`); }
  if (!text?.trim() || url.username || url.password) throw new ToolError(`${name} must be an http or https address without a password`);
  return url;
}
export const OWN = field("own", "I own this site or may test it", { type: "checkbox", help: "Needed for addresses that are not on this computer" });
/** Tests that press hard on a server need the owner's word. */
export function permitted(url: URL, own: string | undefined) {
  if (!isOwnComputer(url.hostname) && own !== "true") throw new ToolError(`Confirm that you own ${url.hostname} or may test it`);
}
