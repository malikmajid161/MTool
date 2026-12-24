import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** One folder can have several names, such as a link or RUNNER~1 on Windows. Tools compare paths as text, so everything uses the real one. */
export const realFolder = (path: string) => { try { return realpathSync.native(path); } catch { return path; } };

/** Folder of Mtool itself. */
export const HOME = realFolder(fileURLToPath(new URL("..", import.meta.url)));

function chosen(): string {
  const i = process.argv.indexOf("--project");
  // Removed, so that the other arguments keep their places.
  const [, value] = i > 0 ? process.argv.splice(i, 2) : [];
  if (i > 0 && !value) throw new Error("--project needs a folder");
  // npm changes the working folder and keeps the original one here.
  const path = value ?? process.env.MTOOL_PROJECT;
  return realFolder(path ? resolve(process.env.INIT_CWD ?? process.cwd(), path) : resolve(HOME));
}

/** The project under test. Without a choice it is the demo shop inside Mtool. */
export const PROJECT = chosen();
/** The same folder always has the same identity, and two folders with equal settings have different ones. */
export const projectId = (project: string) => createHash("sha256").update(process.platform === "win32" ? resolve(project).toLowerCase() : resolve(project)).digest("hex").slice(0, 16);
export const PROJECT_ID = projectId(PROJECT);
export const MANIFEST = "mtool.manifest.json";

/** Results stay in Mtool's own folder, so that a tested project gets no files that nobody asked for. */
export const outputFor = (project: string) => resolve(project) === resolve(HOME) ? join(HOME, "mtool-output")
  : join(HOME, "mtool-output", "projects", `${basename(project).replace(/[^\w.-]/g, "_")}-${createHash("sha256").update(resolve(project)).digest("hex").slice(0, 8)}`);
export const OUTPUT = outputFor(PROJECT);

/** MTOOL_PORT as a valid TCP port, or the fallback. Throws a clear error on a bad value instead of letting
 *  Number("foo")=NaN or Number("")=0 silently bind a random port. */
export function readPort(fallback: number): number {
  const raw = process.env.MTOOL_PORT?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`MTOOL_PORT must be a whole number between 1 and 65535 — got "${raw}".`);
  return n;
}
