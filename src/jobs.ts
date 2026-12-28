import type { IncomingMessage, ServerResponse } from "node:http";
import { RequestError } from "./errors.ts";

interface AnyEvent { type: "progress" | "done" }
type Kind = "check" | "site" | "investigation" | "recipe" | "health" | "tool" | "setup" | "examination" | "cleanup";
interface Job { kind: Kind; id: string; events: AnyEvent[]; listeners: Set<(e: AnyEvent) => void> }

/** One heavy job at a time: browsers and databases would otherwise disturb each other's timing. */
export class Jobs {
  #current: Job | null = null;
  #waiting: (() => void)[] = [];

  isRunning(kind: Kind, id: string) { return this.#current?.kind === kind && this.#current.id === id; }

  assertFree() {
    const job = this.#current;
    if (!job) return;
    const link = { kind: job.kind, id: job.id };
    if (job.kind === "check") throw new RequestError(409, "check_running", `Check ${job.id} is still running`, job.id, link);
    throw new RequestError(409, "busy", `Mtool is still working on ${job.kind === "site" ? "a website check" : job.kind === "recipe" ? "a recipe run" : job.kind === "health" ? "a health review" : job.kind === "tool" ? "a tool" : job.kind === "examination" ? "a project" : job.kind === "setup" ? "the setup of a project" : job.kind === "cleanup" ? "a cleanup" : "an investigation"}. Wait until it finishes`, undefined, link);
  }

  /** Reserves the slot at once. The work must send a "done" event only through its return. */
  async run<E extends AnyEvent, T>(kind: Kind, id: string, work: (send: (e: E) => void) => Promise<T>): Promise<T> {
    this.assertFree();
    const job: Job = { kind, id, events: [], listeners: new Set() };
    this.#current = job;
    let last: AnyEvent | undefined;
    const publish = (e: AnyEvent) => { job.events.push(e); for (const listener of [...job.listeners]) listener(e); };
    try {
      // "done" is held back until the slot is free, so a client can start the next job on that event.
      return await work((e) => { if (e.type === "done") last = e; else publish(e); });
    } finally {
      this.#current = null;
      publish(last ?? { type: "done" });
      for (const go of this.#waiting.splice(0)) go();
    }
  }

  /** For work that Mtool starts by itself: waits for the slot instead of failing. Aborting ends the wait. */
  async runWhenFree<E extends AnyEvent, T>(kind: Kind, id: string, signal: AbortSignal, work: (send: (e: E) => void) => Promise<T>): Promise<T> {
    while (this.#current && !signal.aborted) {
      await new Promise<void>((go) => { const done = () => { signal.removeEventListener("abort", done); go(); }; this.#waiting.push(done); signal.addEventListener("abort", done, { once: true }); });
      // The owner of the finished work records its result first, so two jobs never look busy together.
      await new Promise((go) => setImmediate(go));
    }
    signal.throwIfAborted();
    return this.run(kind, id, work);
  }

  stream(kind: Kind, id: string, req: IncomingMessage, res: ServerResponse, finished: AnyEvent) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    const job = this.isRunning(kind, id) ? this.#current : null;
    const send = (e: AnyEvent) => {
      res.write(`data: ${JSON.stringify(e)}\n\n`);
      if (e.type === "done") { job?.listeners.delete(send); res.end(); }
    };
    if (!job) return send(finished);
    job.listeners.add(send);
    req.once("close", () => job.listeners.delete(send));
    for (const e of [...job.events]) send(e);
  }
}
