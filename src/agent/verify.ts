// Verifier agent: for every problem in a finished review, re-reads the file at the stated place
// and decides whether the claim still holds. Deterministic (no AI), so it can also run as a check
// on Mtool itself. A verdict comes with the exact line that supports it, and the lines it read.
// This is the "second pair of eyes" the user asked for.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import type { ExaminedProblem } from "../../contracts/examination.ts";
import type { HealthProblem } from "../../contracts/health.ts";

export type Verdict = "confirmed" | "false-alarm" | "needs-human";

export interface VerifiedFinding {
  id: string;
  title: string;
  severity: "problem" | "warning" | "note";
  verdict: Verdict;
  reason: string;
  /** The file and line that the verifier looked at. */
  file: string | null;
  line: number | null;
  /** The exact text that decided the verdict. */
  excerpt: string;
}

export interface VerifyReport {
  total: number;
  confirmed: number;
  suspect: number; // false-alarm count
  needs_human: number;
  findings: VerifiedFinding[];
}

type AnyProblem = ExaminedProblem | HealthProblem;

async function readLines(root: string, place: AnyProblem["place"]): Promise<{ lines: string[]; all: string } | null> {
  if (!place) return null;
  try {
    // The project itself can be reached through a link or a short Windows name, so both sides are resolved.
    const base = await realpath(root), path = await realpath(join(base, place.file));
    const local = relative(base, path);
    if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) return null;
    const info = await stat(path);
    if (!info.isFile() || info.size > 2_000_000) return null;
    const all = await readFile(path, "utf8");
    return { lines: all.split(/\r?\n/), all };
  } catch {
    return null;
  }
}

/** A value is written into the text of a query: the stated line should still interpolate a value into SQL. */
function checkSqlInjection(text: string): Verdict {
  // The claim is specifically SQL injection, so the string must look like a real query, not any sentence that happens to use "from" or "where".
  const sqlLike = (q: string) => /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|DROP|CREATE|ALTER|REPLACE\s+INTO|MERGE|WITH)\b/i.test(q) || /\bSELECT\b[\s\S]*\bFROM\b/i.test(q) || /\bUPDATE\b[\s\S]*\bSET\b/i.test(q);
  // JS template literal with an interpolation.
  const tpl = /`([^`]*\$\{[^}]+\}[^`]*)`/.exec(text);
  if (tpl && sqlLike(tpl[1]!)) return "confirmed";
  // Python f-string.
  const f = /\bf["']([^"\\]*\{[^}]+\}[^"\\]*)["']/.exec(text);
  if (f && sqlLike(f[1]!)) return "confirmed";
  // PHP / JS concatenation.
  const concat = /["']([^"\\]+)["']\s*\.?\s*\+?\s*\$?\w+|\$\w+\s*\.?\s*["']([^"\\]+)["']/.exec(text);
  if (concat) { const seg = concat[1] ?? concat[2] ?? ""; if (sqlLike(seg)) return "confirmed"; }
  return "needs-human";
}

function checkEmptyCatch(line: string, nextLine: string): Verdict {
  // ...catch(x){} or catch: pass
  if (/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(line)) return "confirmed";
  if (/^\s*except[^:]*:\s*$/.test(line) && /^\s*pass\s*(#.*)?$/.test(nextLine)) return "confirmed";
  if (/^\s*catch\b[^{]*\{\s*$/.test(line) && /^\s*\}\s*$/.test(nextLine)) return "confirmed";
  return "needs-human";
}

function checkTestSwitchedOff(line: string): Verdict {
  if (/\b(?:it|test|describe)\.(only|skip)\s*\(/.test(line)) return "confirmed";
  if (/\bxdescribe\s*\(|\bxit\s*\(|@Ignore\b|@pytest\.mark\.skip\b/.test(line)) return "confirmed";
  return "needs-human";
}

function checkHardcodedSecret(line: string): Verdict {
  // The engine mentions a secret; verify by checking the stored line still has a credential-style assignment
  // whose value is NOT a placeholder/env/test marker.
  const m = /(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|bearer|private[_-]?key)\s*[:=]\s*["'`]([^"'`]{4,})["'`]/i.exec(line);
  if (!m) return "needs-human";
  const value = m[1]!;
  if (/^\$\{|^process\.env|^os\.environ|^env\.|^<[^>]+>$|^xxx+$|^(your|my|fake|dummy|test|sample|demo|example|placeholder|change[-_]?me)/i.test(value)) return "false-alarm";
  if (value.length < 8 || /^[a-z]+$/.test(value)) return "false-alarm";
  return "confirmed";
}

function checkMissingPicture(_line: string, root: string, problem: AnyProblem): Verdict {
  const m = /A (?:picture|logo or icon) is missing:\s*(.+)$/.exec(problem.title);
  if (!m) return "needs-human";
  const name = m[1]!.trim().replace(/^@assets\//, "");
  // The engine already looked; verify the file really is absent in the folder root and a few common asset folders.
  for (const prefix of ["", "public/", "static/", "assets/", "src/", "docs/.vitepress/public/", "docs/public/", "src/assets/", "app/assets/"]) {
    if (existsSync(join(root, prefix + name))) return "false-alarm";
  }
  return "confirmed";
}

function checkLinksToMissingFile(_line: string, root: string, problem: AnyProblem): Verdict {
  const m = /links to a missing file:\s*(.+)$/.exec(problem.title);
  if (!m) return "needs-human";
  const target = m[1]!.trim();
  // If any of these exist, the engine was wrong.
  const pageDir = problem.place ? problem.place.file.split("/").slice(0, -1).join("/") : "";
  // Relative link: only accept a file that actually resolves from the page's folder (skipping ./).
  if (!target.startsWith("/")) {
    const rel = target.replace(/^\.\//, "");
    const candidates = [rel, rel + ".md", rel + ".mdx", rel.replace(/\.html$/, ".md"), rel + "/index.md", rel + "/README.md"];
    for (const candidate of candidates) {
      const resolved = pageDir ? pageDir + "/" + candidate : candidate;
      if (existsSync(join(root, resolved.split("/").reduce((a: string[], s) => s === ".." ? (a.slice(0, -1)) : s === "." ? a : [...a, s], [] as string[]).join("/")))) return "false-alarm";
    }
  } else {
    // Absolute link: try under known documentation-site roots only.
    const clean = target.replace(/^\//, "");
    const candidates = [clean, clean + ".md", clean + ".mdx", clean.replace(/\.html$/, ".md"), clean + "/index.md", clean + "/README.md"];
    for (const candidate of candidates) {
      for (const prefix of ["docs/", "docs/.vitepress/public/", "docs/public/", "docs/static/", "public/", "static/", "website/static/", "site/static/"]) {
        if (existsSync(join(root, prefix, candidate))) return "false-alarm";
      }
    }
  }
  // Pictures are commonly carried under a public or assets tree. If the basename exists somewhere under the project, it is likely the same file.
  if (/\.(png|jpe?g|webp|avif|gif|svg|ico)$/i.test(target)) {
    const name = target.split("/").pop()!;
    try {
      const walk = (dir: string, depth: number): boolean => {
        if (depth > 4) return false;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (/^(node_modules|\.git|dist|build|coverage)$/.test(entry.name)) continue;
          if (entry.isFile() && entry.name === name) return true;
          if (entry.isDirectory() && walk(join(dir, entry.name), depth + 1)) return true;
        }
        return false;
      };
      if (walk(root, 0)) return "false-alarm";
    } catch { /* keep */ }
  }
  return "needs-human";
}

function checkNoLicence(root: string): Verdict {
  // The engine already checks file names + README + package files. For verification, do the same check again.
  const listed = readdirSync(root);
  if (listed.some((n) => /^(?:licen[cs]e|copying|unlicense)/i.test(n))) return "false-alarm";
  const readme = listed.find((n) => /^readme(\.|$)/i.test(n));
  if (readme) {
    try { const txt = readFileSync(join(root, readme), "utf8"); if (/\blicen[cs]ed under\b|open-sourced software licen[cs]ed|all rights reserved/i.test(txt)) return "false-alarm"; } catch { /* keep */ }
  }
  for (const n of ["package.json", "composer.json", "Cargo.toml", "pyproject.toml"]) {
    try { if (/^\s*"?license"?\s*[:=]\s*["{\[]/m.test(readFileSync(join(root, n), "utf8"))) return "false-alarm"; } catch { /* keep */ }
  }
  return "confirmed";
}

function checkNoReadme(root: string): Verdict {
  return readdirSync(root).some((n) => /^readme(\.|$)/i.test(n)) ? "false-alarm" : "confirmed";
}

/**
 * Walks every problem and decides whether a second reading supports the claim.
 * The verifier never contradicts a "confirmed" with speculation: it answers "needs-human"
 * when it does not have a rule to decide, so a human knows where to look.
 */
export async function verifyFindings(root: string, problems: AnyProblem[]): Promise<VerifyReport> {
  const findings: VerifiedFinding[] = [];
  for (const p of problems) {
    const place = p.place;
    const file = place?.file ?? null, line = place?.line ?? null;
    const loaded = place ? await readLines(root, place) : null;
    const target = loaded && line ? (loaded.lines[line - 1] ?? "") : "";
    const next = loaded && line ? (loaded.lines[line] ?? "") : "";
    let verdict: Verdict = "needs-human";
    let reason = "No verifier rule for this title.";

    const t = p.title;
    if (place && (!loaded || !line || line < 1 || line > loaded.lines.length)) {
      reason = "The cited file or line could not be read.";
    } else if (t.startsWith("A value is written into the text of a query")) {
      verdict = checkSqlInjection(target); reason = verdict === "confirmed" ? "The stated line still interpolates a value into an SQL fragment." : "No interpolation found on the stated line; a human should read the function.";
    } else if (t === "An error is caught and thrown away") {
      verdict = checkEmptyCatch(target, next); reason = verdict === "confirmed" ? "The catch block is still empty." : "The catch block may handle the error on a nearby line.";
    } else if (t === "A test is switched off" || t === "Only one test runs, the others are switched off") {
      verdict = checkTestSwitchedOff(target); reason = verdict === "confirmed" ? ".only or .skip is still on this line." : "The marker was not found on the stated line.";
    } else if (/\b(secret|password|key|token)\b/i.test(t) && /\bin the code\b|is in the code|hard[- ]?coded/i.test(t)) {
      verdict = checkHardcodedSecret(target); reason = verdict === "confirmed" ? "A credential assignment with a non-placeholder value is on the stated line." : verdict === "false-alarm" ? "The value looks like a placeholder, test, or env reference." : "No credential pattern on the stated line.";
    } else if (/^A picture is missing:|^A logo or icon is missing:/.test(t)) {
      verdict = checkMissingPicture(target, root, p); reason = verdict === "false-alarm" ? "The file exists under a common asset folder." : "The file was not found at any usual place.";
    } else if (/links to a missing file:/.test(t)) {
      verdict = checkLinksToMissingFile(target, root, p); reason = verdict === "false-alarm" ? "A candidate resolution (same path or with .md/.html) exists." : "A human should check whether the published site rewrites this link.";
    } else if (loaded && p.area === "structure" && /(?:have more than|has) \d+ lines$/.test(t)) {
      const [, kind, count] = /(have more than|has) (\d+) lines$/.exec(t)!;
      const matches = kind === "has" ? loaded.lines.length === Number(count) : loaded.lines.length > Number(count);
      verdict = matches ? "confirmed" : "needs-human";
      reason = "The cited file has " + loaded.lines.length + " lines." + (matches ? "" : " This differs from the finding.");
    } else if (t === "The project has no license") {
      verdict = checkNoLicence(root); reason = verdict === "false-alarm" ? "A LICENSE/COPYING file or a license field was found on a second reading." : "No license file or field found on a second reading.";
    } else if (t === "The project has no README") {
      verdict = checkNoReadme(root); reason = verdict === "false-alarm" ? "A README file was found on a second reading." : "No README found on a second reading.";
    } else if (t === "A file path comes from user input without a safe-path check") {
      verdict = /\bfs\.(read|write|create|open|unlink|rm)[A-Za-z]*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The line still calls fs with a value, without a visible containment check." : "No fs call found on the stated line.";
    } else if (t === "A shell command is built from user input") {
      verdict = /\b(exec|execSync|spawn|spawnSync|execFile|execFileSync)\s*\(/.test(target) && /\+|\$\{/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The call still builds its command string with a value." : "No string concatenation around the call on the stated line.";
    } else if (t.endsWith("innerHTML is set from user input") || t.endsWith("outerHTML is set from user input") || t === "dangerouslySetInnerHTML receives user input") {
      verdict = /innerHTML\s*=|dangerouslySetInnerHTML\s*=\s*\{\{/.test(target + next) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The assignment is still there." : "The assignment was not found on the stated line.";
    } else if (t === "eval is called" || t === "new Function(...) is used" || /is called with a string, which runs as code/.test(t)) {
      verdict = /\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*["\'`]|setInterval\s*\(\s*["\'`]/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The unsafe dynamic-code call is still there." : "The call was not found on the stated line.";
    } else if (t === "Math.random is used for a value that protects access") {
      verdict = /Math\.random\s*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "Math.random is still used for a security-sensitive value." : "Math.random not found on the stated line.";
    } else if (/redirect target comes from user input/.test(t)) {
      verdict = /\b(?:redirect|location\.(?:href|assign|replace))\b/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The redirect target is still a raw value." : "The redirect call was not found on the stated line.";
    } else if (t === "A server-side HTTP call uses a URL from user input") {
      verdict = /\b(?:fetch|axios|got|http|https|needle|superagent|request|client)\b.*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The HTTP call is still there." : "The HTTP call was not found on the stated line.";
    } else if (t === "A regular expression can take very long on crafted input") {
      verdict = /\/.*(?:[+*].*[+*]|\([^)]*[+*][^)]*\)[+*]).*\//.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The catastrophic-backtracking pattern is still there." : "The regex was not found on the stated line.";
    } else if (/poison the object prototype/.test(t)) {
      verdict = /Object\.assign|\b_\.merge|lodash\.merge|defaultsDeep/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The unsafe merge is still there." : "The merge call was not found on the stated line.";
    } else if (t === "A state-changing route has no visible CSRF protection") {
      verdict = /\.(?:post|put|delete|patch)\s*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The state-changing route is still declared here." : "The route was not found on the stated line.";
    } else if (/jwt\.verify is called without an algorithms list|jwt\.verify allows the 'none' algorithm|jwt\.sign uses a short secret/.test(t)) {
      verdict = /\b(?:jwt|jsonwebtoken)\.(verify|sign)\s*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The jwt call is still there." : "The jwt call was not found on the stated line.";
    } else if (t === "An authentication-style route has no rate limit visible") {
      verdict = /\.(?:post|put)\s*\(.*(login|signin|signup|register|reset|auth|verify|forgot|token)/i.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "An authentication-style route is still defined here." : "No matching route found on the stated line.";
    } else if (t === "TLS certificate check is turned off" || t === "NODE_TLS_REJECT_UNAUTHORIZED is set to 0 in code") {
      verdict = /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["\']0["\']/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "TLS verification is still turned off here." : "The unsafe setting was not found on the stated line.";
    } else if (/An outbound call uses http:\/\/ \(no TLS\)/.test(t)) {
      verdict = /["\'`]http:\/\//.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The http:// URL is still on this line." : "No http:// literal was found on the stated line.";
    } else if (t === "pickle is used to deserialize data") {
      verdict = /\b(?:pickle|cPickle|_pickle)\.(?:loads|load)\s*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "pickle.load(s) is still called here." : "No pickle call on the stated line.";
    } else if (t === "yaml.load is called without SafeLoader") {
      verdict = /\byaml\.load\s*\(/.test(target) && !/SafeLoader|safe_load|BaseLoader/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "yaml.load without a safe Loader is still here." : "A safe Loader is present or the call was not found.";
    } else if (/subprocess is called with shell=True|os\.system is called with a built string/.test(t)) {
      verdict = /shell\s*=\s*True|\bos\.system\s*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The shell call is still here." : "No shell call on the stated line.";
    } else if (t === "Flask app.run is called with debug=True" || t === "DEBUG is set to True in code" || t === "SECRET_KEY is written in the code") {
      verdict = /debug\s*=\s*True|DEBUG\s*=\s*True|SECRET_KEY\s*=\s*["\']/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "The unsafe setting is still on this line." : "The setting was not found on the stated line.";
    } else if (t === "A Python HTTP call disables TLS verification") {
      verdict = /verify\s*=\s*False/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "verify=False is still on this call." : "verify=False not on the stated line.";
    } else if (t === "A weak hash (MD5/SHA1) is used on a credential") {
      verdict = /hashlib\.(?:md5|sha1)\s*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "A weak hash call is still here." : "No weak-hash call on the stated line.";
    } else if (/Python (?:eval|exec)\(\.\.\.\) is called/.test(t)) {
      verdict = /\b(?:eval|exec)\s*\(/.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "eval/exec is still called." : "No eval/exec call on the stated line.";
    } else if (t === "random module is used for a value that protects access") {
      verdict = /\brandom\./.test(target) ? "confirmed" : "needs-human";
      reason = verdict === "confirmed" ? "A Python random call is still here." : "No random call on the stated line.";
    }

    findings.push({ id: p.id, title: p.title, severity: p.severity, verdict, reason, file, line, excerpt: target.slice(0, 200) });
  }
  const confirmed = findings.filter((f) => f.verdict === "confirmed").length;
  const suspect = findings.filter((f) => f.verdict === "false-alarm").length;
  const needs_human = findings.filter((f) => f.verdict === "needs-human").length;
  return { total: findings.length, confirmed, suspect, needs_human, findings };
}
/** Only persist the decision and reason. Raw verifier excerpts may contain credentials. */
export async function recordVerification(root: string, problems: HealthProblem[]) {
  const { findings, ...summary } = await verifyFindings(root, problems);
  findings.forEach(({ verdict, reason }, i) => { problems[i]!.verification = { verdict, reason }; });
  return summary;
}
