// Connected folders: Mtool examines a folder when it is connected and again after a big change.
//
//   POST /api/workspace          {folder, allow_runs?}  -> 202 ConnectedFolder
//   POST /api/workspace/remove   {folder}               -> 200 {}
//   POST /api/workspace/notifications {on}              -> {on, shown, message}   shown: the sample appeared
//   GET  /api/workspace                                 -> {folders: ConnectedFolder[], notifications: boolean}
//   GET  /api/workspace/events   SSE: one {kind:"snapshot"} first, then a WorkspaceEvent for every change
//
// Connected folders are remembered. After a restart a folder is examined only if it changed a lot meanwhile,
// if Mtool's own checks changed, or if its first examination never finished.
//
// Every examination started here is an ordinary one: open GET /api/examinations/:id for its full detail.

/** What differs between the project now and the version that was last examined. */
export interface ChangeSet { added: number; changed: number; deleted: number; /** Up to 50 of the files, for display. */ files: { file: string; change: "added" | "changed" | "deleted" }[] }

export interface ConnectedFolder {
  folder: string;
  project: string;
  /** Whether the developer allowed Mtool to run the project's own code, in a copy, for automatic examinations. */
  allow_runs: boolean;
  /** queued: waits for other work. running: an examination runs now. watching: idle, waiting for a big change. */
  status: "queued" | "running" | "watching" | "error";
  /** Why the current or latest examination started, in words. */
  reason: string;
  /** The step that runs now, or null. */
  step: string | null;
  /** The current or latest examination. */
  examination_id: string | null;
  summary: string | null;
  problems: number | null;
  /** Changes since the last examination that are too small to start a new one. */
  pending: ChangeSet;
  message: string | null;
  examinations: number;
}

export type WorkspaceEvent =
  | { kind: "snapshot"; at: string; folders: ConnectedFolder[]; notifications: boolean }
  | { kind: "notifications"; at: string; on: boolean }
  | { kind: "folder"; at: string; state: ConnectedFolder }
  | { kind: "step"; at: string; folder: string; step: string; /** GET this path for a picture of what the browser shows. */ shot?: string }
  | { kind: "removed"; at: string; folder: string };
