import type { Setup, SetupEvent } from "../../contracts/setup.ts";
import { RequestError } from "../errors.ts";
import { newId } from "../store.ts";
import { initProject } from "./init.ts";

const PATIENCE_MS = 20 * 60_000;
class Stopped extends Error {}

/** Leads the questions of the setup through the API instead of a terminal. */
export class SetupTalk {
  setup: Setup;
  #send: (e: SetupEvent) => void = () => {};
  #answer: { ok: (text: string) => void; no: (e: Error) => void } | null = null;
  #count = 0;
  constructor(folder: string) { this.setup = { setup_id: newId(), folder, status: "running", log: [], question: null, started_at: new Date().toISOString(), manifest: null, error: null }; }

  #tell(step: string) { this.#send({ type: "progress", step, at: new Date().toISOString() }); }

  answer(questionId: unknown, text: unknown) {
    if (!this.#answer || !this.setup.question) throw new RequestError(409, "no_question", "The setup is not waiting for an answer");
    if (questionId !== this.setup.question.question_id) throw new RequestError(409, "other_question", "This question was already answered. Reload the setup");
    if (typeof text !== "string" || text.length > 1000) throw new RequestError(400, "invalid_answer", "Send the answer as a text");
    const { kind, fallback } = this.setup.question, value = text.trim() || fallback;
    if (kind === "yes_no" && !/^(yes|no)$/i.test(value)) throw new RequestError(400, "invalid_answer", "Answer yes or no");
    const { ok } = this.#answer;
    Object.assign(this.setup, { question: null, status: "running" }); this.#answer = null;
    this.setup.log.push({ from: "user", text: value || "(empty)" });
    ok(value);
  }
  stop() { if (!this.#answer) throw new RequestError(409, "no_question", "The app is being observed. The setup can be stopped at the next question"); this.#answer.no(new Stopped()); }

  async run(send: (e: SetupEvent) => void, init = initProject) {
    this.#send = send;
    const s = this.setup;
    try {
      s.manifest = await init(s.folder, {
        say: (text) => { s.log.push({ from: "mtool", text }); this.#tell(text.trim().split("\n")[0]!); },
        ask: (text, fallback = "") => new Promise<string>((ok, no) => {
          const timer = setTimeout(() => no(new Stopped("Nobody answered for 20 minutes")), PATIENCE_MS), done = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => { clearTimeout(timer); f(...a); };
          this.#answer = { ok: done(ok), no: done(no) };
          s.log.push({ from: "mtool", text });
          Object.assign(s, { status: "waiting", question: { question_id: `q${++this.#count}`, text: text.trim(), kind: /^(yes|no)$/.test(fallback) ? "yes_no" : "text", fallback } });
          this.#tell(text.trim());
        }),
      });
      s.status = s.manifest ? "finished" : "stopped";
    } catch (e) { Object.assign(s, e instanceof Stopped ? { status: "stopped", error: e.message || null } : { status: "error", error: (e as Error).message }); }
    s.question = null; this.#answer = null;
  }
}
