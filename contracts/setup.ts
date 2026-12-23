/** Choosing, setting up and switching the tested project. */
export interface KnownProject {
  folder: string;
  name: string;
  project_id: string;
  /** true: it has mtool.manifest.json and can be opened. */
  ready: boolean;
  /** true: this Mtool tests it now. */
  current: boolean;
  last_opened: string;
}

/** What Mtool sees by reading only. Nothing was run. */
export interface ProjectInspection {
  folder: string;
  name: string;
  project_id: string;
  ready: boolean;
  /** Commands that the setup would run. null when an automatic setup is not possible. */
  commands: string[] | null;
  /** Names of secrets that would be replaced. Never their values. */
  disabled: string[];
  notes: string[];
  /** Why an automatic setup is not possible, and what to do. */
  problem: string | null;
  /** Projects inside this folder, when the folder itself is none. Offer them as choices. Those that can be set up come first. */
  projects?: FoundProject[];
}
export interface FoundProject {
  folder: string;
  name: string;
  /** Below the inspected folder, for example "LearnAI/apps". */
  path: string;
  /** null: it can be set up. Otherwise the reason why not. */
  problem: string | null;
}

export interface SetupQuestion {
  question_id: string;
  text: string;
  kind: "yes_no" | "text";
  /** An empty answer means this. */
  fallback: string;
}

export interface Setup {
  setup_id: string;
  folder: string;
  /** waiting: "question" needs an answer from a person. */
  status: "running" | "waiting" | "finished" | "stopped" | "error";
  /** Everything Mtool said and every answer, in order. */
  log: { from: "mtool" | "user"; text: string }[];
  question: SetupQuestion | null;
  started_at: string;
  /** Path of the new mtool.manifest.json. */
  manifest: string | null;
  error: string | null;
}
export interface SetupEvent { type: "progress" | "done"; step: string; at: string }

export interface FolderList { path: string; parent: string | null; folders: { name: string; path: string; is_project: boolean }[] }
