import { watch, type FSWatcher } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import type { WatchState } from "../contracts/evidence.ts";

const SKIP = /(^|[\\/])(\.[^\\/]+|node_modules|dist|build|out|target|coverage|mtool-output|mtool-recipes|mtool-checks|test-results|__pycache__)([\\/]|$)/;
const CODE = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".tsx", ".vue", ".svelte", ".css", ".scss", ".html", ".sql", ".json", ".graphql", ".py", ".go", ".rs", ".java", ".rb", ".php", ".cs", ".yml", ".yaml"]);

/**
 * Repeats a check when code of the tested project changes. The server watches its own folder,
 * so a copy of the project in another folder can never start a check of this one.
 */
export class Watcher {
  #watcher: FSWatcher | null = null;
  #timer: NodeJS.Timeout | undefined;
  #waiting = false;
  #folder: string;
  #quiet: number;
  #run: (build: string) => Promise<string>;
  state: WatchState;

  /** run starts a check and returns its ID. It may fail while another job works. */
  constructor(folder: string, project: string, run: (build: string) => Promise<string>, quiet = 700) {
    this.#folder = folder;
    this.#run = run;
    this.#quiet = quiet;
    this.state = { project_id: project, active: false, build: null, since: null, last_change: null, last_check_id: null, checks_started: 0, message: "Not watching" };
  }

  async start(build: string): Promise<WatchState> {
    this.stop();
    await stat(this.#folder);
    this.#watcher = watch(this.#folder, { recursive: true }, (_event, name) => {
      if (!name || SKIP.test(name) || !CODE.has(extname(name).toLowerCase())) return;
      this.state.last_change = { file: name.replaceAll("\\", "/"), at: new Date().toISOString() };
      this.#soon();
    }).on("error", (e) => { this.stop(); this.state.message = `Watching stopped: ${e.message}`; });
    Object.assign(this.state, { active: true, build, since: new Date().toISOString(), last_change: null, last_check_id: null, checks_started: 0, message: "Waiting for a change" });
    return this.state;
  }

  /** Several saves become one check. A change during a check starts one more afterwards. */
  #soon() { clearTimeout(this.#timer); this.#timer = setTimeout(() => void this.#go(), this.#quiet); }
  async #go() {
    if (!this.state.active || this.#waiting) return;
    this.#waiting = true;
    try {
      this.state.last_check_id = await this.#run(this.state.build!);
      this.state.checks_started++;
      this.state.message = `Checking after a change in ${this.state.last_change?.file}`;
    } catch {
      this.state.message = "Waiting until Mtool has finished another job";
      this.#timer = setTimeout(() => void this.#go(), 1500);
    } finally { this.#waiting = false; }
  }

  stop(): WatchState {
    clearTimeout(this.#timer);
    this.#watcher?.close();
    this.#watcher = null;
    Object.assign(this.state, { active: false, message: "Not watching" });
    return this.state;
  }
}
