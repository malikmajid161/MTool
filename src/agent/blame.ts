/**
 * Ties a finding to the commit that last changed its line. When Mtool proves a bug at a place in the code,
 * `git blame` on that one line says which commit last touched it, who wrote it and when — so the report does
 * not only say where a failure shows and what triggers it, but who to ask about it. Reads git only; changes nothing.
 */
import { spawnSync } from "node:child_process";

export interface Introduced { commit: string; author: string; date: string; summary: string }

/** The commit that last changed `file` at `line` (1-based), or null when the line is uncommitted or this is not a git repo. */
export function blameLine(root: string, file: string, line: number): Introduced | null {
  if (!Number.isInteger(line) || line < 1) return null;
  const r = spawnSync("git", ["-C", root, "blame", "-L", `${line},${line}`, "--porcelain", "--", file], { encoding: "utf8", timeout: 10_000 });
  if (r.status !== 0 || !r.stdout) return null;
  const lines = r.stdout.split("\n");
  const commit = lines[0]?.split(" ")[0] ?? "";
  if (!/^[0-9a-f]{7,40}$/.test(commit) || /^0{7,40}$/.test(commit)) return null; // uncommitted / not-committed line
  const field = (name: string) => lines.find((l) => l.startsWith(`${name} `))?.slice(name.length + 1) ?? "";
  const author = field("author") || "unknown";
  const when = Number(field("author-time"));
  const date = Number.isFinite(when) && when > 0 ? new Date(when * 1000).toISOString().slice(0, 10) : "";
  const summary = field("summary").slice(0, 120);
  return { commit: commit.slice(0, 12), author, date, summary };
}
