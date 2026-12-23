/**
 * Finds the commit where a project's own check started failing. Blame says who last touched a line; this
 * says when a test began to fail. It clones the repo into a throwaway copy (the developer's repo is never
 * touched), checks out recent commits one by one, runs the check, and reports the newest commit that still
 * passed and the commit right after it that fails — the one where the failure begins.
 *
 * Bounded on purpose: it looks back a limited number of commits and runs the check in a copy. It only proves
 * (runs the real check); it never guesses.
 */
import { spawnSync } from "node:child_process";
import { existsSync, symlinkSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute } from "../health/tools.ts";

export interface Breaking {
  /** The commit where the check first fails, scanning back from HEAD. */
  commit: string;
  author: string;
  date: string;
  summary: string;
  /** The commit just before it that still passed, when one was found within the window. */
  last_good: string | null;
  /** How many commits were tried. */
  looked: number;
}

/** A line to show the user while the search runs. */
export type Say = (text: string) => void;

/**
 * Walks back from HEAD running `command` (in `cwd` relative to the repo) until the check passes; the newest
 * failing commit above that pass is where the failure began. Returns null if HEAD already passes, the repo
 * has no history, or the check never passed within `maxCommits`.
 */
export async function findBreakingCommit(root: string, command: string[], cwd = ".", maxCommits = 12, say: Say = () => {}, secondsPerRun = 180): Promise<{ result: Breaking | null; note: string }> {
  const git = (dir: string, ...a: string[]) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  if (git(root, "rev-parse", "--is-inside-work-tree").stdout.trim() !== "true") return { result: null, note: "Not a git repository, so there is no history to search." };
  const commits = git(root, "log", "--format=%H", "-n", String(maxCommits + 1)).stdout.trim().split("\n").filter(Boolean);
  if (commits.length < 2) return { result: null, note: "Too little history to find where a check started failing." };

  const dest = await mkdtemp(join(tmpdir(), "mtool-bisect-"));
  try {
    if (git(dest, "clone", "--local", "--no-hardlinks", "--quiet", root, "repo").status !== 0 && git(root, "clone", "--local", "--no-hardlinks", "--quiet", root, join(dest, "repo")).status !== 0) {
      // Fall back to a plain copy of the repo (history included) when a local clone is refused.
      await cp(root, join(dest, "repo"), { recursive: true });
    }
    const repo = join(dest, "repo");
    // Dependencies are untracked, so a checkout leaves them in place; link them from the original so each run can build.
    for (const dep of ["node_modules", ".venv", "venv"]) if (existsSync(join(root, dep)) && !existsSync(join(repo, dep))) try { symlinkSync(join(root, dep), join(repo, dep)); } catch { /* best effort */ }
    const runAt = async (sha: string): Promise<boolean> => {
      if (git(repo, "checkout", "--quiet", "--force", sha).status !== 0) throw new Error(`could not check out ${sha.slice(0, 8)}`);
      const r = await execute(command, cwd === "." ? repo : join(repo, cwd), secondsPerRun);
      return r.code === 0 && !r.late;
    };

    let looked = 0, lastFail: string | null = null;
    for (const sha of commits) {
      looked++;
      say(`Checking ${sha.slice(0, 8)} (${looked} of up to ${commits.length})`);
      let passed: boolean;
      try { passed = await runAt(sha); } catch { return { result: null, note: "The check could not run against an older commit (its setup may differ)." }; }
      if (looked === 1 && passed) return { result: null, note: "The check passes at the latest commit, so nothing is failing to trace." };
      if (passed) {
        // sha passes; lastFail (the commit just newer) is where the failure begins.
        if (!lastFail) return { result: null, note: "The check passes here, so there is nothing to trace." };
        const info = (fmt: string) => git(root, "show", "-s", `--format=${fmt}`, lastFail!).stdout.trim();
        const when = Number(info("%at"));
        return { result: { commit: lastFail.slice(0, 12), author: info("%an") || "unknown", date: Number.isFinite(when) && when > 0 ? new Date(when * 1000).toISOString().slice(0, 10) : "", summary: info("%s").slice(0, 120), last_good: sha.slice(0, 12), looked }, note: "Found where the check started failing." };
      }
      lastFail = sha;
    }
    // Every commit in the window failed.
    if (lastFail) { const info = (fmt: string) => git(root, "show", "-s", `--format=${fmt}`, lastFail!).stdout.trim(); const when = Number(info("%at")); return { result: { commit: lastFail.slice(0, 12), author: info("%an") || "unknown", date: Number.isFinite(when) && when > 0 ? new Date(when * 1000).toISOString().slice(0, 10) : "", summary: info("%s").slice(0, 120), last_good: null, looked }, note: `The check failed at all ${looked} commits looked at; it may have been failing longer than that.` }; }
    return { result: null, note: "Nothing to trace." };
  } finally { await rm(dest, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}
