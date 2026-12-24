/**
 * A reviewed, reversible cleanup plan. The companion lists clutter (build output, logs, OS leftovers,
 * committed dependency folders) and duplicate files; this turns them into candidates the user chooses from,
 * one by one. Mtool never selects anything itself and never deletes — an approved item is MOVED to a trash
 * folder inside the project, recorded in a manifest so it can be restored.
 *
 * The exact plan the user saw is persisted server-side with a content fingerprint of every candidate. Apply
 * loads that plan by id and re-checks each file, so swapping a file's contents between the plan and the
 * approval does not sneak a different file into the trash. Reads git/fs only until an approved move.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

export interface CleanupCandidate {
  path: string;
  kind: "clutter" | "duplicate-copy";
  why: string;
  bytes: number;
  age_days: number | null;
  /** Size + a content hash for small files, taken when the plan was built; re-checked before moving. */
  fingerprint: string;
  protected: boolean;
  protected_reason?: string;
}
export interface CleanupPlan { plan_id: string; folder: string; trash: string; candidates: CleanupCandidate[]; note: string }

/** Never offer to move these — not clutter even if a pattern matched near them. */
const PROTECTED = /(^|\/)(\.git|src|lib|app|tests?|contracts?|\.github)(\/|$)|\.(ts|tsx|js|jsx|py|go|rs|java|rb|php)$/i;
const plansDir = (output: string) => join(output, "cleanup");

async function fingerprint(p: string): Promise<{ bytes: number; mtimeMs: number; hash: string } | null> {
  try {
    const s = await stat(p);
    if (s.size <= 1_000_000) return { bytes: s.size, mtimeMs: s.mtimeMs, hash: createHash("sha1").update(await readFile(p)).digest("hex").slice(0, 16) };
    // Large file: hashing it whole on every plan would be slow, but size-only lets a same-size content swap
    // pass the "swapped after /plan is refused" check. Hash a cheap, fixed sample (first + middle + last 64 KiB)
    // instead — fast and content-sensitive. Honest limitation: a same-byte-length edit lying entirely between
    // the sampled windows is not guaranteed to be detected. This only gates a reversible move-to-trash, so the
    // residual risk is a recoverable mis-move, not data loss.
    const N = 65_536, fh = await open(p, "r");
    try {
      const buf = Buffer.alloc(N), read = async (pos: number) => { const { bytesRead } = await fh.read(buf, 0, N, Math.max(0, pos)); return Buffer.from(buf.subarray(0, bytesRead)); };
      const hash = createHash("sha1").update(`${s.size}:`).update(await read(0)).update(await read(Math.floor(s.size / 2))).update(await read(s.size - N)).digest("hex").slice(0, 16);
      return { bytes: s.size, mtimeMs: s.mtimeMs, hash };
    } finally { await fh.close(); }
  } catch { return null; }
}
const fpString = (f: { bytes: number; hash: string }) => `${f.bytes}:${f.hash}`;

/** Builds and persists a cleanup plan from a survey's clutter and duplicates. Nothing is pre-selected. */
export async function cleanupPlan(folder: string, survey: { extra: { file: string; why: string; bytes: number }[]; duplicates: { bytes: number; files: string[] }[] }, output: string): Promise<CleanupPlan> {
  const trash = join(folder, ".mtool-trash");
  const candidates: CleanupCandidate[] = [];
  const add = async (rel: string, kind: CleanupCandidate["kind"], why: string, bytes: number) => {
    const fp = await fingerprint(join(folder, rel));
    const isProtected = PROTECTED.test(rel);
    candidates.push({ path: rel, kind, why, bytes: fp?.bytes ?? bytes, age_days: fp ? Math.floor((Date.now() - fp.mtimeMs) / 86_400_000) : null, fingerprint: fp ? fpString(fp) : "missing", protected: isProtected, ...(isProtected ? { protected_reason: "a source or system location — Mtool will not move it" } : {}) });
  };
  for (const e of survey.extra) if (!e.file.endsWith("/")) await add(e.file, "clutter", e.why, e.bytes);
  for (const d of survey.duplicates) for (const copy of d.files.slice(1)) await add(copy, "duplicate-copy", `identical to ${d.files[0]}`, d.bytes);
  const plan_id = createHash("sha1").update(folder + "|" + candidates.map((c) => `${c.path}@${c.fingerprint}`).sort().join(",")).digest("hex").slice(0, 16);
  const movable = candidates.filter((c) => !c.protected).length;
  const plan: CleanupPlan = { plan_id, folder, trash, candidates, note: candidates.length ? `${candidates.length} candidate${candidates.length === 1 ? "" : "s"} (${movable} movable). Nothing is selected or removed until you approve each one; approved items move to .mtool-trash and can be restored.` : "Nothing to clean up." };
  await mkdir(plansDir(output), { recursive: true });
  await writeFile(join(plansDir(output), `${plan_id}.json`), JSON.stringify(plan));
  return plan;
}

async function loadPlan(output: string, planId: string): Promise<CleanupPlan | null> {
  if (!/^[0-9a-f]{16}$/.test(planId)) return null;
  return JSON.parse(await readFile(join(plansDir(output), `${planId}.json`), "utf8").catch(() => "null")) as CleanupPlan | null;
}

/**
 * Moves the approved paths to a per-plan trash folder (reversible), recording a manifest so each can be restored.
 * Refuses an unknown/expired plan, protected paths, anything outside the folder, and any file whose contents
 * changed since the plan (fingerprint mismatch). Trash names are unique, so nothing is ever overwritten.
 */
export async function applyCleanup(folder: string, planId: string, paths: string[], output: string): Promise<{ moved: string[]; skipped: { path: string; reason: string }[] }> {
  const plan = await loadPlan(output, planId);
  if (!plan || plan.folder !== folder) return { moved: [], skipped: paths.map((p) => ({ path: p, reason: "unknown or expired plan — scan the folder again" })) };
  const moved: string[] = [], skipped: { path: string; reason: string }[] = [];
  const bin = join(plan.trash, planId);
  await mkdir(bin, { recursive: true });
  const manifestPath = join(bin, "manifest.json");
  const manifest: { original: string; stored: string; at: string }[] = JSON.parse(await readFile(manifestPath, "utf8").catch(() => "[]"));
  let n = manifest.length;
  for (const rel of paths) {
    const candidate = plan.candidates.find((c) => c.path === rel);
    if (!candidate) { skipped.push({ path: rel, reason: "not in the plan" }); continue; }
    if (candidate.protected) { skipped.push({ path: rel, reason: "protected location" }); continue; }
    const src = join(folder, rel);
    if (relative(folder, src).startsWith("..") || rel.split(/[\\/]/).includes("..")) { skipped.push({ path: rel, reason: "outside the project" }); continue; }
    const fp = await fingerprint(src);
    if (!fp) { skipped.push({ path: rel, reason: "no longer there" }); continue; }
    if (fpString(fp) !== candidate.fingerprint) { skipped.push({ path: rel, reason: "changed since the plan — scan again" }); continue; }
    const stored = `${String(n).padStart(4, "0")}-${rel.split(/[\\/]/).pop()}`; // unique within this plan's bin
    const dest = join(bin, stored);
    if (existsSync(dest)) { skipped.push({ path: rel, reason: "a trash slot was occupied" }); continue; }
    try { await rename(src, dest); manifest.push({ original: rel, stored, at: new Date().toISOString() }); moved.push(rel); n++; } catch (e) { skipped.push({ path: rel, reason: (e as Error).message }); }
  }
  await writeFile(manifestPath, JSON.stringify(manifest));
  return { moved, skipped };
}

/** Restores trashed items to their original paths, refusing any whose original path is now occupied. */
export async function restoreCleanup(folder: string, planId: string, originals: string[]): Promise<{ restored: string[]; skipped: { path: string; reason: string }[] }> {
  const restored: string[] = [], skipped: { path: string; reason: string }[] = [];
  // plan_id is client-supplied and goes into a filesystem path — a bad one (e.g. "../..") must never escape the
  // trash dir. It is always the 16-hex id that cleanupPlan minted, so reject anything else outright.
  if (!/^[0-9a-f]{16}$/.test(planId)) return { restored, skipped: originals.map((path) => ({ path, reason: "invalid plan_id" })) };
  const bin = join(folder, ".mtool-trash", planId);
  const manifest: { original: string; stored: string; at: string }[] = JSON.parse(await readFile(join(bin, "manifest.json"), "utf8").catch(() => "[]"));
  const inside = (base: string, target: string) => { const r = relative(base, target); return r === "" || (!r.startsWith("..") && !isAbsolute(r)); };
  for (const rel of originals) {
    const entry = [...manifest].reverse().find((m) => m.original === rel); // most recent trashing of this path
    if (!entry) { skipped.push({ path: rel, reason: "not in this trash" }); continue; }
    const dest = join(folder, rel), src = join(bin, entry.stored);
    // Never restore to a path outside the project, nor move a file from outside the trash dir (a crafted
    // manifest must not turn restore into an arbitrary file move).
    if (rel.split(/[\\/]/).includes("..") || !inside(folder, dest)) { skipped.push({ path: rel, reason: "outside the project" }); continue; }
    if (!inside(bin, src)) { skipped.push({ path: rel, reason: "outside the trash" }); continue; }
    if (existsSync(dest)) { skipped.push({ path: rel, reason: "the original path is occupied again" }); continue; }
    try { await mkdir(join(dest, ".."), { recursive: true }); await rename(src, dest); restored.push(rel); } catch (e) { skipped.push({ path: rel, reason: (e as Error).message }); }
  }
  return { restored, skipped };
}

/** What is currently recoverable from the project's trash, across plans. */
export async function trashContents(folder: string): Promise<{ plan_id: string; original: string; stored: string; at: string }[]> {
  const trash = join(folder, ".mtool-trash");
  const out: { plan_id: string; original: string; stored: string; at: string }[] = [];
  for (const planId of await readdir(trash).catch(() => [] as string[])) {
    const manifest = await readFile(join(trash, planId, "manifest.json"), "utf8").catch(() => null);
    if (manifest) for (const m of JSON.parse(manifest) as { original: string; stored: string; at: string }[]) out.push({ plan_id: planId, ...m });
  }
  return out;
}
