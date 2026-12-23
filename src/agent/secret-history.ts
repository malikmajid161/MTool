/**
 * Finds secrets that were ever committed to git history. Mtool's security step already scans the current
 * files; this goes further: a key that was committed and later deleted still lives in the history and is a
 * real leak — anyone with the repo can read it, so it must be rotated. This scans recent history for added
 * secrets and reports the commit and file, with the value MASKED. It never prints a key.
 *
 * Reads git only; changes nothing. Bounded to a window of recent commits so it stays fast.
 */
import { spawnSync } from "node:child_process";

export interface HistorySecret {
  kind: string;
  commit: string;
  author: string;
  date: string;
  file: string;
  /** The secret with all but a hint masked — never the real value. */
  masked: string;
}

/** Secret shapes. Each names the kind and matches the literal; the match is masked before it leaves this file. */
const SECRETS: [RegExp, string][] = [
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, "a private key"],
  [/AKIA[0-9A-Z]{16}/, "an AWS access key id"],
  [/\bASIA[0-9A-Z]{16}\b/, "an AWS temporary key id"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}/, "a GitHub token"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, "a Slack token"],
  [/\bAIza[0-9A-Za-z_\-]{35}/, "a Google API key"],
  [/\bsk-[A-Za-z0-9]{20,}/, "an API secret key (sk-…)"],
  [/\bsk_live_[A-Za-z0-9]{16,}/, "a Stripe live key"],
  [/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/, "a JWT"],
  [/(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*["']([^"'\s]{8,})["']/i, "a hard-coded secret"],
];

/** Shows only enough to recognise the value: its first 3 characters and its length. Never the secret itself. */
const mask = (s: string) => `${s.slice(0, 3)}… (${s.length} chars)`;

/** Scans the last `maxCommits` commits for secrets that were added. Returns one finding per distinct secret+file. */
export function scanHistory(root: string, maxCommits = 300): { secrets: HistorySecret[]; note: string } {
  const isRepo = spawnSync("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" }).stdout.trim() === "true";
  if (!isRepo) return { secrets: [], note: "Not a git repository, so there is no history to scan." };
  // Added lines only (+), with the commit and file they belong to. -U0 keeps the diff small.
  const r = spawnSync("git", ["-C", root, "log", `--max-count=${maxCommits}`, "-p", "-U0", "--no-color", "--no-merges", "--pretty=format:%x00%H%x1f%an%x1f%at%x1f%s"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  if (r.status !== 0 || !r.stdout) return { secrets: [], note: "Could not read the git history." };
  const secrets: HistorySecret[] = [];
  const seen = new Set<string>();
  let commit = "", author = "", date = "", file = "";
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("\x00")) { const [h, an, at] = line.slice(1).split("\x1f"); commit = (h ?? "").slice(0, 12); author = an ?? ""; const w = Number(at); date = Number.isFinite(w) && w > 0 ? new Date(w * 1000).toISOString().slice(0, 10) : ""; continue; }
    if (line.startsWith("+++ ")) { file = line.replace(/^\+\+\+ (b\/)?/, "").trim(); continue; }
    if (line.startsWith("diff --git")) { const m = / b\/(.+)$/.exec(line); if (m) file = m[1]!; continue; }
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    const added = line.slice(1);
    for (const [re, kind] of SECRETS) {
      const m = re.exec(added);
      if (!m) continue;
      const value = m[1] ?? m[0];
      if (/^(example|changeme|your[_-]?|xxx+|placeholder|dummy|test[_-]?|fake)/i.test(value) || /\$\{|<[^>]+>|%[A-Z_]+%/.test(value)) break; // obvious placeholders, not real secrets
      const key = `${kind}:${file}:${mask(value)}`;
      if (seen.has(key)) break; seen.add(key);
      secrets.push({ kind, commit, author, date, file, masked: mask(value) });
      break;
    }
    if (secrets.length >= 200) break;
  }
  return { secrets, note: secrets.length ? `${secrets.length} secret${secrets.length === 1 ? "" : "s"} found in the last ${maxCommits} commits. Rotate each — it is in the history even if the file was later changed.` : `No secrets found in the last ${maxCommits} commits.` };
}
