/**
 * A reviewed cleanup plan. The companion lists clutter (build output, logs, OS leftovers, committed dep
 * folders) and duplicate files; this turns them into candidates the user chooses from, one by one. Mtool
 * never selects anything itself, never deletes — it moves an approved item to a trash folder inside the
 * project, so every removal is reversible. Protected and recently-changed files are flagged, never offered blind.
 */
import { stat, mkdir, rename, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";

export interface CleanupCandidate {
  path: string;
  kind: "clutter" | "duplicate-copy";
  why: string;
  bytes: number;
  /** Days since the file last changed; recent files are riskier to remove. */
  age_days: number | null;
  /** True when Mtool will not offer to move it (a protected or source location). */
  protected: boolean;
  protected_reason?: string;
}
export interface CleanupPlan { folder: string; trash: string; candidates: CleanupCandidate[]; note: string }

/** Never offer to move these — they are not clutter even if a pattern matched near them. */
const PROTECTED = /(^|\/)(\.git|src|lib|app|tests?|contracts?|\.github)(\/|$)|\.(ts|tsx|js|jsx|py|go|rs|java|rb|php)$/i;

async function ageDays(p: string): Promise<number | null> { try { const s = await stat(p); return Math.floor((Date.now() - s.mtimeMs) / 86_400_000); } catch { return null; } }

/**
 * Builds a cleanup plan from a survey's clutter and duplicate lists. Duplicates offer only the extra COPIES,
 * never the first file, and nothing is pre-selected. The caller shows each candidate for explicit approval.
 */
export async function cleanupPlan(folder: string, survey: { extra: { file: string; why: string; bytes: number }[]; duplicates: { bytes: number; files: string[] }[] }): Promise<CleanupPlan> {
  const trash = join(folder, ".mtool-trash");
  const candidates: CleanupCandidate[] = [];
  const add = async (rel: string, kind: CleanupCandidate["kind"], why: string, bytes: number) => {
    const isProtected = PROTECTED.test(rel);
    candidates.push({ path: rel, kind, why, bytes, age_days: await ageDays(join(folder, rel)), protected: isProtected, ...(isProtected ? { protected_reason: "a source or system location — Mtool will not move it" } : {}) });
  };
  for (const e of survey.extra) if (!e.file.endsWith("/")) await add(e.file, "clutter", e.why, e.bytes); // a whole dir is reported, not auto-moved
  for (const d of survey.duplicates) for (const copy of d.files.slice(1)) await add(copy, "duplicate-copy", `identical to ${d.files[0]}`, d.bytes);
  const movable = candidates.filter((c) => !c.protected).length;
  return { folder, trash, candidates, note: candidates.length ? `${candidates.length} candidate${candidates.length === 1 ? "" : "s"} (${movable} movable). Nothing is selected or removed until you approve each one; approved items move to .mtool-trash and can be restored.` : "Nothing to clean up." };
}

/**
 * Moves the approved paths into the project's trash folder (reversible). Refuses anything protected, anything
 * outside the folder, and anything that changed since the plan (freshness guard). Returns what moved and what did not.
 */
export async function applyCleanup(folder: string, paths: string[], plan: CleanupPlan): Promise<{ moved: string[]; skipped: { path: string; reason: string }[] }> {
  const moved: string[] = [], skipped: { path: string; reason: string }[] = [];
  await mkdir(plan.trash, { recursive: true });
  for (const rel of paths) {
    const candidate = plan.candidates.find((c) => c.path === rel);
    if (!candidate) { skipped.push({ path: rel, reason: "not in the plan" }); continue; }
    if (candidate.protected) { skipped.push({ path: rel, reason: "protected location" }); continue; }
    const src = join(folder, rel);
    if (relative(folder, src).startsWith("..") || rel.split(/[\\/]/).includes("..")) { skipped.push({ path: rel, reason: "outside the project" }); continue; }
    if (!existsSync(src)) { skipped.push({ path: rel, reason: "no longer there" }); continue; }
    const now = await ageDays(src);
    if (candidate.age_days !== null && now !== null && now < candidate.age_days) { skipped.push({ path: rel, reason: "changed since the plan — examine again" }); continue; }
    const dest = join(plan.trash, rel.split(/[\\/]/).join("__"));
    try { await mkdir(join(dest, ".."), { recursive: true }); await rename(src, dest); moved.push(rel); } catch (e) { skipped.push({ path: rel, reason: (e as Error).message }); }
  }
  return { moved, skipped };
}

/** Lists what is currently in the project's trash, so the user can see what can be restored. */
export async function trashContents(folder: string): Promise<string[]> {
  const trash = join(folder, ".mtool-trash");
  try { return (await readdir(trash)).map((n) => n); } catch { return []; }
}
