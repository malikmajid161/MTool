import { realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { Scalar } from "../../contracts/evidence.ts";
import type { ProjectCheck, ToolEvent, ToolRun } from "../../contracts/toolbox.ts";
import { RequestError } from "../errors.ts";
import { parts } from "../health/tools.ts";
import { newId } from "../store.ts";
import { findProgram, install, npmEntry, stateOf, toolPython } from "./install.ts";
import { findTool } from "./registry.ts";
import type { Sessions } from "./sessions.ts";
import { address, ToolError, type Tool } from "./types.ts";

const HIDDEN = "[hidden]", LONGEST = 20_000;
type Say = (e: ToolEvent) => void;

/** Checks the values of the user before anything starts. */
export function readInputs(tool: Tool, given: unknown): Record<string, string> {
  if (given !== undefined && (!given || typeof given !== "object" || Array.isArray(given))) throw new RequestError(400, "invalid_inputs", "Send the inputs as an object");
  const all = (given ?? {}) as Record<string, unknown>, inputs: Record<string, string> = {};
  const unknown = Object.keys(all).find((k) => !tool.fields.some((f) => f.name === k));
  if (unknown) throw new RequestError(400, "invalid_inputs", `${tool.name} has no field "${unknown}". It has: ${tool.fields.map((f) => f.name).join(", ") || "none"}`);
  for (const f of tool.fields) {
    const value = all[f.name];
    const kinds = f.type === "number" ? ["string", "number"] : f.type === "checkbox" ? ["string", "boolean"] : ["string"];
    if (value !== undefined && !kinds.includes(typeof value)) throw new RequestError(400, "invalid_inputs", `${f.label} must be a ${f.type === "number" ? "number" : f.type === "checkbox" ? "yes or no" : "text"}`);
    const text = value === undefined ? f.default : String(value);
    if (text.length > 100_000) throw new RequestError(400, "invalid_inputs", `${f.label} is too long`);
    if (f.required && !text.trim()) throw new RequestError(400, "invalid_inputs", `${f.label} is missing`);
    // A value such as {{port}} is filled in later.
    if (text && !text.includes("{{")) {
      if (f.type === "number" && !Number.isFinite(Number(text))) throw new RequestError(400, "invalid_inputs", `${f.label} must be a number`);
      if (f.type === "select" && !f.options.includes(text)) throw new RequestError(400, "invalid_inputs", `${f.label} must be one of: ${f.options.join(", ")}`);
    }
    // A wrong address is refused here, before a browser or a program starts.
    if (text.trim() && !text.includes("{{") && ["url", "server", "endpoint"].includes(f.name)) {
      try { if (/^\d+$/.test(text.trim())) throw new ToolError(`${f.label} is not a valid address`); address(text.trim(), f.label); } catch (e) { throw new RequestError(400, "invalid_inputs", (e as Error).message); }
    }
    inputs[f.name] = text;
  }
  return inputs;
}

/** Everything in these inputs that must not be stored, and the inputs without it. */
export function hideInputs(tool: Tool, inputs: Record<string, string>): { shown: Record<string, string>; secrets: string[] } {
  const secrets: string[] = [], shown: Record<string, string> = {};
  for (const [name, value] of Object.entries(inputs)) {
    if (tool.fields.find((f) => f.name === name)?.type === "secret") {
      if (value) secrets.push(value);
      try { const p = new URL(value).password; if (p) secrets.push(p, decodeURIComponent(p)); } catch { /* not an address */ }
      shown[name] = value ? HIDDEN : "";
    } else if (name === "headers") shown[name] = value.replace(/^([^:\n]*(?:auth|key|token|cookie|secret)[^:\n]*:\s*)(.+)$/gim, (_, head: string, v: string) => { secrets.push(v.trim(), v.replace(/^(bearer|basic)\s+/i, "").trim()); return head + HIDDEN; });
    else if (name === "steps") shown[name] = value.replace(/^(\s*fill\s+.+?\s*\*=\s*)(.+)$/gim, (_, head: string, v: string) => { secrets.push(v.trim()); return head + HIDDEN; });
    else shown[name] = value;
  }
  return { shown, secrets: [...new Set(secrets)].filter((s) => s.length > 3).sort((a, b) => b.length - a.length) };
}
/** Works on finished values, so that a secret with special characters is found as well. */
export function scrub<T>(value: T, secrets: string[]): T {
  if (typeof value === "string") return secrets.reduce((t, s) => t.replaceAll(s, HIDDEN), value as string) as T;
  if (Array.isArray(value)) return value.map((v) => scrub(v, secrets)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, secrets)])) as T;
  return value;
}

export function newRun(tool: { id: string; name: string }, title: string, inputs: Record<string, string> = {}): ToolRun {
  return { schema_version: 1, run_id: newId(), tool_id: tool.id, tool_name: tool.name, title, status: "running", outcome: null, summary: "Working", started_at: new Date().toISOString(), finished_at: null, duration_ms: 0, inputs, problems: [], metrics: [], tables: [], text: "", values: {}, files: [], session: null, steps: [], error: null };
}
export const progress = (say: Say) => (step: string) => say({ type: "progress", step, at: new Date().toISOString() });
const close = (run: ToolRun, started: number) => Object.assign(run, { finished_at: new Date().toISOString(), duration_ms: Math.round(performance.now() - started) });

export class Toolbox {
  project: string; output: string; sessions: Sessions;
  constructor(project: string, output: string, sessions: Sessions) {
    // Windows also knows folders by a short name such as RUNNER~1. Tools report the long one.
    this.project = realpathSync.native(project); this.output = output; this.sessions = sessions;
  }

  async save(run: ToolRun) {
    await mkdir(join(this.output, run.run_id), { recursive: true });
    await writeFile(join(this.output, run.run_id, "run.json"), JSON.stringify(run, null, 2));
  }

  async install(tool: Tool, run: ToolRun, send: Say) {
    const started = performance.now();
    try { await install(tool, progress(send)); Object.assign(run, { status: "finished", outcome: "info", summary: `${tool.name} is ready` }); } catch (e) { Object.assign(run, { status: "error", summary: "The installation failed", error: (e as Error).message }); }
    await this.save(close(run, started) as ToolRun);
  }

  /** Runs one tool. Every failure becomes part of the result. */
  async run(tool: Tool, run: ToolRun, inputs: Record<string, string>, send: Say, more: string[] = []): Promise<ToolRun> {
    const started = performance.now(), folder = join(this.output, run.run_id), say = progress(send), hidden = hideInputs(tool, inputs), secrets = [...hidden.secrets, ...more];
    run.inputs = scrub(hidden.shown, more);
    const session = this.sessions.prepare(tool, folder);
    try {
      await mkdir(folder, { recursive: true });
      const all = await parts(this.project), { state, message } = await stateOf(tool, all);
      if (state !== "ready") throw new ToolError(state === "needs_install" ? `${tool.name} is not installed yet. ${message}` : message);
      const r = await tool.run({
        inputs, project: this.project, folder, say, npm: npmEntry(tool, tool.kind === "project" ? all : null), python: toolPython(tool), serve: session.serve, onStop: session.onStop,
        program: (name) => { const path = findProgram([name]); if (!path) throw new ToolError(`${name} is not installed`); return path; },
      });
      if (tool.serves) { const url = r.url ?? ""; run.session = session.keep(tool.name, url); if (url) r.values = { ...r.values, url }; }
      const problems = (r.problems ?? []).slice(0, 200).map((p, i) => ({ id: `t${i + 1}`, ...p }));
      Object.assign(run, scrub({ status: "finished", outcome: r.outcome, summary: r.summary, problems, metrics: r.metrics ?? [], tables: r.tables ?? [], text: (r.text ?? "").slice(0, LONGEST), values: r.values ?? {}, files: r.files ?? [] }, secrets));
    } catch (e) {
      await session.drop();
      Object.assign(run, scrub({ status: "error", outcome: null, summary: `${tool.name} could not finish`, error: (e as Error).message }, secrets));
    } finally { if (!run.session) await session.drop(); }
    close(run, started);
    await this.save(run);
    return run;
  }

  /** Runs the steps of a project check in one timeline. A later step can use what an earlier one found. */
  async runCheck(check: ProjectCheck, run: ToolRun, send: Say) {
    const started = performance.now(), say = progress(send), kept: Record<string, Scalar> = {}, open: string[] = [];
    const env = { ...process.env, ...(parseEnv(await readFile(join(this.project, ".env"), "utf8").catch(() => "")) as Record<string, string>) };
    try {
      for (const [i, step] of check.steps.entries()) {
        const tool = findTool(step.tool_id)!, one = newRun(tool, step.title || tool.name), used: string[] = [];
        run.steps.push(one);
        say(`Step ${i + 1} of ${check.steps.length}: ${one.title}`);
        try {
          const filled = Object.fromEntries(Object.entries(step.inputs).map(([k, text]) => [k, text.replace(/\{\{\s*(env\.)?([\w.-]+)\s*\}\}/g, (_, isEnv: string | undefined, name: string) => {
            if (isEnv) { const v = /^(MTOOL_|GROQ_API_KEY$)/i.test(name) ? undefined : env[name]; if (!v) throw new ToolError(`${name} is not in the .env file of your project`); if (v.length > 3) used.push(v); return v; }
            if (!(name in kept)) throw new ToolError(`No earlier step kept a value named "${name}". Kept so far: ${Object.keys(kept).join(", ") || "none"}`);
            return String(kept[name]);
          })]));
          await this.run(tool, one, readInputs(tool, filled), send, used);
        } catch (e) { Object.assign(one, { status: "error", summary: "This step could not start", error: scrub((e as Error).message, used), finished_at: new Date().toISOString() }); }
        if (one.session) open.push(one.session.session_id);
        if (one.status === "finished") for (const [name, path] of Object.entries(step.keep)) {
          if (path in one.values) kept[name] = one.values[path]!;
          else { Object.assign(one, { status: "error", error: `This step has no value "${path}". It has: ${Object.keys(one.values).slice(0, 30).join(", ") || "none"}` }); break; }
        }
        // What follows would build on something that is already wrong.
        if (one.status === "error" || one.outcome === "failed") break;
      }
    } finally { for (const id of open) await this.sessions.stop(id); for (const s of run.steps) s.session = null; }
    const last = run.steps.at(-1)!, bad = last.status === "error" || last.outcome === "failed", left = check.steps.length - run.steps.length;
    Object.assign(run, { status: "finished", outcome: bad ? "failed" : "passed", problems: last.problems, summary: bad ? `Step ${run.steps.length} stops the check: ${last.error ?? last.summary}${left ? `. ${left} later ${left === 1 ? "step was" : "steps were"} not run` : ""}` : `All ${check.steps.length} steps worked` });
    await this.save(close(run, started) as ToolRun);
  }
}
