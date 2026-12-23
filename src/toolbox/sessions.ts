import type { ChildProcess } from "node:child_process";
import type { ToolSession } from "../../contracts/toolbox.ts";
import { freePort, kill, launch } from "../environment.ts";
import { newId } from "../store.ts";
import { ToolError, type Context, type Tool } from "./types.ts";

const MOST = 8;
interface Open { info: ToolSession; stops: (() => Promise<void> | void)[] }
/** Servers that a tool started. They end when the user stops them, or with Mtool. */
export class Sessions {
  #open = new Map<string, Open>();
  get list(): ToolSession[] { return [...this.#open.values()].map((s) => s.info); }

  /** Functions for one run. keep() turns what was started into a session, and drop() ends it. */
  prepare(tool: Tool, folder: string) {
    const stops: Open["stops"] = [];
    const end = async () => { for (const stop of stops.splice(0).reverse()) await stop(); };
    const serve: Context["serve"] = async (command, address, o = {}) => {
      if (this.#open.size >= MOST) throw new ToolError(`${MOST} servers are already open. Stop one first`);
      const port = String(await freePort()), put = (t: string) => t.replaceAll("{port}", port), url = put(address);
      const child = launch(command.map(put), o.cwd ?? folder, { NO_COLOR: "1", BROWSER: "none", ...o.env });
      let output = "", failed: Error | undefined;
      child.once("error", (e) => { failed = e; });
      for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding("utf8").on("data", (d: string) => { output = (output + d).slice(-4000); });
      stops.push(() => endProcess(child));
      const deadline = Date.now() + (o.seconds ?? 60) * 1000;
      for (;;) {
        if (failed || child.exitCode !== null || child.signalCode) throw new ToolError(`${tool.name} did not start. ${failed?.message ?? output.replace(/\u001b\[[\d;]*m/g, "").trim().slice(-500)}`);
        if (url && await fetch(url + (o.ready ?? "/"), { signal: AbortSignal.timeout(3000) }).then((r) => !o.ready || r.ok, () => false)) return url;
        // A program without an address counts as started when it is still running after this time.
        if (Date.now() > deadline) { if (!url) return ""; throw new ToolError(`${tool.name} did not answer within ${o.seconds ?? 60} seconds. ${output.trim().slice(-300)}`); }
        await new Promise((r) => setTimeout(r, 200));
      }
    };
    const keep = (title: string, url: string): ToolSession => {
      const info = { session_id: newId(), tool_id: tool.id, title, url, started_at: new Date().toISOString() };
      this.#open.set(info.session_id, { info, stops: stops.splice(0) });
      return info;
    };
    return { serve, onStop: (stop: Open["stops"][number]) => { stops.push(stop); }, keep, drop: end };
  }

  async stop(id: string): Promise<boolean> {
    const s = this.#open.get(id);
    if (!s) return false;
    this.#open.delete(id);
    for (const stop of s.stops.reverse()) await stop();
    return true;
  }
  async stopAll() { await Promise.all([...this.#open.keys()].map((id) => this.stop(id))); }
}

async function endProcess(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode) return;
  const closed = new Promise<boolean>((done) => child.once("close", () => done(true)));
  kill(child);
  if (!(await Promise.race([closed, new Promise<boolean>((done) => setTimeout(() => done(false), 4000))]))) kill(child, "SIGKILL");
}
