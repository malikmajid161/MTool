import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AreaResult, HealthProblem } from "../../contracts/health.ts";
import { kill, launch } from "../environment.ts";
import { fixedDatabase } from "../init/detect.ts";
import { ownFile, placeAt, search, isTest, type SourceFile } from "./source.ts";

export type Found = Omit<HealthProblem, "id">;
export interface AreaReport { result: AreaResult; problems: Found[] }
export interface Part { folder: string; name: string; pkg: { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } }

/** The project and the packages directly inside it, such as a separate interface. */
export async function parts(root: string): Promise<Part[]> {
  const folders = [root, ...(await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory() && !/^(node_modules|samples|examples|\.)/.test(d.name)).map((d) => join(root, d.name))];
  const found: Part[] = [];
  for (const folder of folders) {
    const text = await readFile(join(folder, "package.json"), "utf8").catch(() => null);
    if (text) try { found.push({ folder, name: folder === root ? "" : folder.slice(root.length + 1), pkg: JSON.parse(text) }); } catch { /* reported by npm itself */ }
  }
  return found;
}

export async function execute(command: string[], folder: string, seconds: number, env: Record<string, string> = {}): Promise<{ code: number | null; output: string; late: boolean }> {
  const child = launch(command, folder, { CI: "1", NO_COLOR: "1", FORCE_COLOR: "0", ...env });
  let output = "", late = false;
  for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding("utf8").on("data", (d: string) => { if (output.length < 5_000_000) output += d; });
  const timer = setTimeout(() => { late = true; kill(child, "SIGKILL"); }, seconds * 1000);
  const code = await new Promise<number | null>((done) => { child.once("error", () => done(null)); child.once("close", done); });
  clearTimeout(timer);
  return { code, output: output.replace(/\u001b\[[\d;]*m/g, ""), late };
}

const problem = (p: Partial<Found> & Pick<Found, "area" | "severity" | "title" | "why" | "fix">): Found => ({ place: null, evidence: [], more_places: [], ...p });
const area = (area: AreaResult["area"], problems: Found[], checked: number, good: string, absent: string): AreaReport => ({
  problems, result: { area, status: !checked ? "not_checked" : problems.some((p) => p.severity !== "note") ? "problems" : "good", message: !checked ? absent : problems.length ? `${problems.length} finding${problems.length === 1 ? "" : "s"}` : good },
});
const label = (part: Part) => part.name || "the project";

/** What to do about the TypeScript errors that people meet most. The compiler's own text stays in the evidence. */
const TYPE_FIX: Record<string, string> = {
  2307: "Correct the path of this import, or install the package.", 2304: "Import or declare this name before you use it.", 2339: "Use a property that exists on this type, or add it to the type.",
  2345: "Pass a value of the type that the function expects.", 2322: "Assign a value of the declared type, or correct the declared type.", 2531: "Handle the case where this value is null.",
  2532: "Handle the case where this value is undefined.", 18047: "Handle the case where this value is null.", 18048: "Handle the case where this value is undefined.", 7006: "Give this parameter a type.",
  2554: "Pass the number of arguments that the function expects.", 2741: "Add the missing property.", 6133: "Remove this unused name.",
};
export function readTypeErrors(output: string, root: string, folder: string, files: SourceFile[]): Found[] {
  return [...output.matchAll(/^(.+?)\((\d+),\d+\): error TS(\d+): (.+)$/gm)].map(([, path, line, code, text]) => {
    const file = ownFile(root, folder, path!);
    return problem({ area: "types", severity: "problem", title: text!.length > 140 ? `${text!.slice(0, 139)}…` : text!, why: "The build can fail here, or the code can stop with an error when it runs.", fix: TYPE_FIX[code!] ?? "Make the value and its type agree.", place: file ? placeAt(files, file, Number(line)) : null, evidence: [`TS${code} at ${path}:${line}: ${text}`] });
  });
}

export async function types(root: string, all: Part[], files: SourceFile[]): Promise<AreaReport> {
  const found: Found[] = [];
  const skipped:string[]=[];
  let checked = 0;
  for (const part of all) {
    // In a workspace the compiler is installed once, at the top.
    const tsc = [part.folder, root].map((f) => join(f, "node_modules", "typescript", "bin", "tsc")).find(existsSync) ?? "";
    const config=existsSync(join(part.folder,"tsconfig.json"));
    if (!config || !tsc) {
      skipped.push(label(part)+" — "+[!config && "missing tsconfig.json",!tsc && "compiler not found under project or workspace node_modules/typescript"].filter(Boolean).join(", "));
      continue;
    }
    checked++;
    const { code, output } = await execute(["node", tsc, "--noEmit", "--pretty", "false"], part.folder, 180);
    const errors = readTypeErrors(output, root, part.folder, files);
    found.push(...errors);
    if (code !== 0 && !errors.length) found.push(problem({ area: "types", severity: "problem", title: `The type check of ${label(part)} could not finish`, why: "Type errors would stay hidden.", fix: "Run the command by hand and follow its message.", evidence: [output.trim().slice(0, 500)] }));
  }
  return area("types", found, checked, "No type errors", skipped.join(" · ") || "No package folders detected");
}

export async function lint(root: string, all: Part[], files: SourceFile[]): Promise<AreaReport> {
  const found: Found[] = [];
  const skipped: string[] = [];
  let checked = 0;
  for (const part of all) {
    const eslint = join(part.folder, "node_modules", "eslint", "bin", "eslint.js");
    // The JavaScript launcher of the package works on every system. The files in .bin differ between Windows and the others.
    const launcher = join(part.folder, "node_modules", "oxlint", "bin", "oxlint"), linked = ["oxlint.cmd", "oxlint"].map((n) => join(part.folder, "node_modules", ".bin", n)).find((p, k) => (k === 1 || process.platform === "win32") && existsSync(p));
    const oxlint = existsSync(launcher) ? ["node", launcher] : linked ? [linked] : null;
    const eslintConfig = (await readdir(part.folder)).some((n) => /^(eslint\.config\.|\.eslintrc)/.test(n));
    const oxlintConfig = (await readdir(part.folder)).some((n) => /^\.?oxlintrc(\.|$)/.test(n));
    if (eslintConfig && existsSync(eslint)) {
      checked++;
      const { output } = await execute(["node", eslint, ".", "--format", "json"], part.folder, 180);
      let results: { filePath: string; messages: { ruleId: string | null; severity: number; message: string; line?: number }[] }[] = [];
      try { results = JSON.parse(output.slice(output.indexOf("["))); } catch { found.push(problem({ area: "lint", severity: "warning", title: `ESLint could not finish in ${label(part)}`, why: "Its rules protect nothing while it fails.", fix: "Run it by hand and follow its message.", evidence: [output.trim().slice(0, 500)] })); }
      for (const r of results) for (const m of r.messages) {
        const file = ownFile(root, part.folder, r.filePath);
        found.push(problem({ area: "lint", severity: m.severity === 2 ? "problem" : "warning", title: m.message, why: "This breaks a rule that the project set for itself.", fix: `Follow the rule ${m.ruleId ?? ""}, or change the rule if the team disagrees with it.`, place: file && m.line ? placeAt(files, file, m.line) : null, evidence: [`${m.ruleId ?? "ESLint"} at ${file}:${m.line ?? "?"}`] }));
      }
    } else if (oxlint) {
      checked++;
      const { output } = await execute([...oxlint, "--format", "json", "."], part.folder, 180);
      const diagnostics = readOxlint(output);
      // Without a readable answer nothing is known about the rules, so it must not look like a clean result.
      if (!diagnostics) found.push(problem({ area: "lint", severity: "warning", title: `Oxlint could not finish in ${label(part)}`, why: "Its rules protect nothing while it fails.", fix: "Run `npx oxlint` by hand and follow its message.", evidence: [output.trim().slice(0, 500) || "It gave no answer"] }));
      for (const d of diagnostics ?? []) {
        const file = ownFile(root, part.folder, d.file);
        if (/(^|\/)node_modules\//.test(d.file.replaceAll("\\", "/"))) continue;
        found.push(problem({ area: "lint", severity: d.error ? "problem" : "warning", title: d.message, why: "This breaks a rule that the project set for itself.", fix: d.help || `Follow the rule ${d.rule}, or change the rule if the team disagrees with it.`, place: file && d.line ? placeAt(files, file, d.line) : null, evidence: [`${d.rule} at ${d.file}${d.line ? ":" + d.line : ""}`] }));
      }
    } else {
      const alternative = /\b(oxlint|biome|standard)\b/.exec(String(part.pkg.scripts?.lint ?? ""))?.[1];
      const reasons = [
        !eslintConfig && !oxlintConfig && "no ESLint or Oxlint config",
        eslintConfig && !existsSync(eslint) && "ESLint config but no local node_modules/eslint binary",
        oxlintConfig && !oxlint && "Oxlint config but no local oxlint binary (run `npm install`)",
        alternative && `npm run lint references ${alternative} (not run here)`,
      ].filter(Boolean);
      skipped.push(label(part) + " — " + reasons.join(", "));
    }
  }
  return area("lint", found, checked, "No broken rules", skipped.join(" · ") || "No package folders detected");
}

/** The answer of `oxlint --format json`: { "diagnostics": [ … ] }. null when it is anything else. */
export function readOxlint(output: string): { message: string; rule: string; error: boolean; help: string; file: string; line: number | null }[] | null {
  const start = output.indexOf("{"), end = output.lastIndexOf("}");
  if (start < 0) return null;
  try {
    const { diagnostics } = JSON.parse(output.slice(start, end + 1)) as { diagnostics?: { message?: string; code?: string; severity?: string; help?: string; filename?: string; labels?: { span?: { line?: number } }[] }[] };
    if (!Array.isArray(diagnostics)) return null;
    return diagnostics.map((d) => ({ message: d.message ?? d.code ?? "A rule is broken", rule: d.code ?? "Oxlint", error: d.severity === "error", help: d.help ?? "", file: d.filename ?? "", line: d.labels?.[0]?.span?.line ?? null }));
  } catch { return null; }
}

/** The names of failed tests, each with the first line of the project in its stack. Knows node:test, Vitest and Jest. */
export function readTestFailures(output: string, root: string, folder: string, files: SourceFile[]): Found[] {
  const heads = [...output.matchAll(/^(?:not ok \d+ - (.+)|\s*(?:FAIL|●|×|✖)\s+(.+))$/gm)].map((m) => ({ name: (m[1] ?? m[2])!.replace(/\s+\(?\d+(\.\d+)?m?s\)?$/, "").trim(), at: m.index })).filter((h) => h.name !== "failing tests:");
  const found = new Map<string, Found>();
  heads.forEach((h, i) => {
    const block = output.slice(h.at, heads[i + 1]?.at ?? h.at + 6000).slice(0, 6000);
    const spots = [...block.matchAll(/(?:\(|at |❯ |location: ')((?:file:\/\/\/?)?(?:[A-Za-z]:)?[^\s():']+\.[cm]?[jt]sx?):(\d+):\d+/g)].flatMap(([, path, line]) => { const file = ownFile(root, folder, path!); return file ? [{ file, line: Number(line) }] : []; });
    const spot = spots.find((s) => !isTest(s.file)) ?? spots.at(-1);
    const reason = /(?:error: (?:\|-\s*)?|AssertionError[^:]*: |Error: )\s*'?(.+)/.exec(block)?.[1]?.trim();
    const key = h.name.replace(/^.* > /, "");
    if (found.has(key) && !spot) return;
    if (!spot && !reason) return;
    found.set(key, problem({ area: "tests", severity: "problem", title: `Test fails: ${key}`, why: "The code no longer does what this test promises, or the test is out of date.", fix: "Read the line below. Decide whether the code or the expectation is wrong, and correct that one.", place: spot ? placeAt(files, spot.file, spot.line) : null, evidence: [reason ?? h.name] }));
  });
  return [...found.values()];
}

export async function tests(root: string, all: Part[], files: SourceFile[], say: (t: string) => void): Promise<AreaReport> {
  const found: Found[] = [];
  let checked = 0;
  for (const part of all) {
    const script = part.pkg.scripts?.test;
    if (!script || /no test specified/.test(script)) continue;
    checked++;
    say(`Running the tests of ${label(part)}`);
    const { code, output, late } = await execute(["npm", "test"], part.folder, 420);
    if (code === 0) continue;
    const failures = late ? [] : readTestFailures(output, root, part.folder, files);
    found.push(...failures);
    if (!failures.length) found.push(problem({ area: "tests", severity: "problem", title: late ? `The tests of ${label(part)} did not end within 7 minutes` : `The tests of ${label(part)} fail`, why: "Nobody can tell whether a change breaks something.", fix: "Run npm test in this folder and follow its last lines.", evidence: [output.trim().slice(-600)] }));
  }
  return area("tests", found, checked, "All tests pass", "The project has no test script");
}
import { securityChecks } from "./security-checks.ts";
import { configSecurityChecks } from "./config-security.ts";
import { pythonSecurityChecks } from "./python-security.ts";
import { mobileSecurityChecks } from "./mobile-security.ts";
import { aiSecurityChecks } from "./ai-security.ts";
import { memorySafetyChecks } from "./memory-safety.ts";
import { scanHistory } from "../agent/secret-history.ts";

const KEYS: [RegExp, string][] = [
  [/\bsk_live_[A-Za-z0-9]{10,}/, "Stripe"], [/\bAKIA[0-9A-Z]{16}\b/, "AWS"], [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "GitHub"], [/\bgsk_[A-Za-z0-9]{30,}/, "Groq"], [/\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/, "OpenAI"], [/\bAIza[0-9A-Za-z_-]{35}\b/, "Google"], [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, "private"],
];
export async function security(root: string, files: SourceFile[]): Promise<AreaReport> {
  const found: Found[] = [];
  const tracked = existsSync(join(root, ".git")) ? await execute(["git", "ls-files"], root, 30) : null;
  for (const file of tracked?.output.split(/\r?\n/).filter((f) => /(^|\/)\.env(\.(local|production|development))?$/.test(f) && !isTest(f)) ?? []) {
    found.push(problem({ area: "security", severity: "problem", title: `${file} is stored in Git`, why: "Everybody who can read the repository can read its secrets.", fix: `Run "git rm --cached ${file}", add it to .gitignore, and replace every secret in it. The old ones stay readable in the history.`, evidence: [`git ls-files lists ${file}`] }));
  }
  for (const [pattern, name] of KEYS) for (const p of search(files, pattern)) {
    // The review itself must not spread the secret.
    p.lines = p.lines.map((l) => l.replace(new RegExp(pattern, "g"), "[secret hidden]"));
    found.push(problem({ area: "security", severity: "problem", title: `A ${name} key is written in the code`, why: "Everybody who sees the code can use this key.", fix: "Replace the key at the service, keep the new one in .env, and read it with process.env.", place: p }));
  }
  // Generic hard-coded secret: a named credential assigned a literal value in source (beyond the known-vendor
  // shapes above). Skips placeholders and env reads so it does not cry wolf.
  const ASSIGN = /\b(?:api[_-]?key|apikey|secret|token|password|passwd|access[_-]?key|private[_-]?key|auth[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["'`]([^"'`\n]{8,})["'`]/gi;
  const PLACEHOLDER = /^(?:process\.env|import\.meta|\$\{|<|xxx+|your[_-]|changeme|example|placeholder|todo|null|undefined|true|false|\.{3})/i;
  const already = new Set(found.map((p) => `${p.place?.file}:${p.place?.line}`));
  for (const f of files.filter((x) => /\.([cm]?[jt]sx?|py|rb|go|php|java|kt|cs|rs|dart|swift|sh|ya?ml|env|toml|ini)$/.test(x.file) && !isTest(x.file) && !/\.d\.ts$/.test(x.file))) {
    const lines = f.text.split("\n");
    lines.forEach((line, i) => {
      const m = ASSIGN.exec(line); ASSIGN.lastIndex = 0;
      // Not secrets: sentences and HTML autocomplete values (spaces), plain words such as a label, and values that say they are for a test, and variables inside a text (PHP, shell).
      if (m && (/\s/.test(m[1]!) || /^[$#@%]?\{|^\$[a-zA-Z_]|^[a-z]+:\d+$/i.test(m[1]!) || /^(?:current|new)-password$|^one-time-code$/.test(m[1]!) || /^[A-Za-z]{1,16}$/.test(m[1]!) || /(?:^|[^a-z])(?:test|dummy|fake|sample|demo)(?:[^a-z]|$)/i.test(m[1]!))) return;
      if (!m || PLACEHOLDER.test(m[1]!.trim()) || /\b(?:env|config)\s*[.[]/.test(line)) return;
      const key = `${f.file}:${i + 1}`; if (already.has(key)) return; already.add(key);
      const place = placeAt(files, f.file, i + 1);
      // The review itself must never repeat the secret — mask the value in the shown lines.
      if (place?.lines) place.lines = place.lines.map((l) => l.split(m[1]!).join("[secret hidden]"));
      found.push(problem({ area: "security", severity: "problem", title: "A secret is written in the code", why: "Everybody who can read the code can read this value, and it stays in the Git history.", fix: "Move it to .env (never committed) and read it with process.env; then rotate the exposed value.", place }));
    });
  }
  for (const f of files.filter((x) => /\.[cm]?[jt]s$/.test(x.file) && !isTest(x.file))) {
    const line = fixedDatabase(f.text);
    if (line) found.push(problem({ area: "security", severity: "warning", title: "The database connection is fixed in the code", why: "Tests and other computers would use the same database, and the password is visible in the code.", fix: "Read the connection from process.env.DATABASE_URL.", place: placeAt(files, f.file, line) }));
  }
  for (const f of securityChecks(files)) found.push(problem(f));
  for (const f of configSecurityChecks(files)) found.push(problem(f));
  for (const f of pythonSecurityChecks(files)) found.push(problem(f));
  for (const f of mobileSecurityChecks(files)) found.push(problem(f));
  for (const f of aiSecurityChecks(files)) found.push(problem(f));
  for (const f of await memorySafetyChecks(root, files)) found.push(problem(f));
  // Git history: a secret ever committed is a leak even if later deleted. Bounded to 300 commits.
  if (existsSync(join(root, ".git"))) {
    try {
      const history = scanHistory(root, 300);
      const byKind = new Map<string, typeof history.secrets>();
      for (const s of history.secrets) { const arr = byKind.get(`${s.kind}|${s.file}`) ?? []; arr.push(s); byKind.set(`${s.kind}|${s.file}`, arr); }
      for (const [, arr] of byKind) {
        const first = arr[0]!;
        found.push(problem({ area: "security", severity: "problem", title: `${first.kind} was committed to Git history in ${first.file}`, why: "Anyone with the repository can read the value in past commits. The value is live even if the file is deleted now.", fix: `Rotate the key at the service. Use "git filter-repo --invert-paths --path ${first.file}" or BFG to remove the file from history, then push --force. Never commit secrets again — keep them in .env.`, evidence: [`${arr.length} commit${arr.length === 1 ? "" : "s"} touched this file with a secret of this kind, first at ${first.commit.slice(0, 8)} by ${first.author}`, `masked: ${first.masked}`] }));
      }
    } catch { /* git missing or the repo has no commits: silent */ }
  }
  return area("security", found, 1, "No stored secrets, no fixed database connection, no known unsafe code patterns", "");
}

interface Weakness { severity: string; via: (string | { title: string; url: string })[]; isDirect: boolean; effects: string[]; fixAvailable: boolean | { name: string; version: string } }
const LEVELS = ["critical", "high", "moderate", "low", "info"];

/** One finding for each package file. A long list of old packages must not hide mistakes in the code. */
export function describeAudit(all: Record<string, Weakness>, file: string, folder: string, files: SourceFile[]): Found {
  const entries = Object.entries(all).sort(([, a], [, b]) => LEVELS.indexOf(a.severity) - LEVELS.indexOf(b.severity) || Number(b.isDirect) - Number(a.isDirect));
  const source = files.find((f) => f.file === file);
  const lineOf = (name: string) => (source?.lines.findIndex((l) => l.includes(`"${name}":`)) ?? -1) + 1;
  const direct = entries.filter(([name, v]) => v.isDirect && lineOf(name) > 0);
  const updates = [...new Set(entries.flatMap(([, v]) => (typeof v.fixAvailable === "object" ? [`${v.fixAvailable.name}@${v.fixAvailable.version}`] : [])))];
  const count = LEVELS.map((l) => [l, entries.filter(([, v]) => v.severity === l).length] as const).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(", ");
  const where = folder || "the project folder";
  return problem({
    area: "packages", severity: /^(critical|high)$/.test(entries[0]![1].severity) ? "problem" : "warning",
    title: `${entries.length} installed package${entries.length === 1 ? " has" : "s have"} known weaknesses (${count})`,
    why: `The most serious is ${entries[0]![0]}. Attackers know these weaknesses. Whether your code uses the affected parts was not checked.`,
    fix: `In ${where}, run "npm audit fix", then the tests.${updates.length ? ` These need a new main version, which can change how your code must use them: ${updates.slice(0, 6).join(", ")}.` : ""}`,
    place: direct[0] ? placeAt(files, file, lineOf(direct[0][0])) : null, more_places: direct.slice(1).map(([name]) => ({ file, line: lineOf(name) })),
    evidence: entries.flatMap(([name, v]) => { const reason = v.via.find((x) => typeof x === "object"); return reason ? [`${name} (${v.severity}): ${reason.title} ${reason.url}`] : []; }).slice(0, 8),
  });
}

/** Try pip-audit on a requirements.txt or pyproject.toml. Silent if pip-audit is not installed. */
async function pipAudit(folder: string, files: SourceFile[]): Promise<Found[]> {
  const reqs = ["requirements.txt", "pyproject.toml"].find((n) => existsSync(join(folder, n)));
  if (!reqs) return [];
  const { output, code } = await execute(["pip-audit", "--format", "json", "-r", reqs], folder, 90);
  if (code !== 0 || !output.trim().startsWith("[")) return []; // pip-audit missing, or nothing to report
  try {
    const list = JSON.parse(output) as { name: string; version: string; vulns?: { id: string; fix_versions?: string[]; description?: string }[] }[];
    const affected = list.filter((p) => (p.vulns ?? []).length);
    if (!affected.length) return [];
    const highest = affected.flatMap((p) => p.vulns ?? []).slice(0, 3);
    const file = reqs;
    return [{ area: "packages", severity: "problem", title: `${affected.length} Python dependenc${affected.length === 1 ? "y has" : "ies have"} known weaknesses`, why: `Affected: ${affected.slice(0, 5).map((p) => `${p.name}@${p.version}`).join(", ")}. ${highest[0]?.id ?? ""}.`, fix: `In ${folder}, update each affected package (e.g. ${affected.slice(0, 2).map((p) => `${p.name} to ${(p.vulns![0]!.fix_versions ?? ["a fixed version"])[0]}`).join("; ")}).`, evidence: affected.slice(0, 6).map((p) => `${p.name}@${p.version} → ${(p.vulns ?? []).map((v) => v.id).join(", ")}`), place: placeAt(files, file, 1), state: "new" as const, proof: "ran" as const, more_places: [] } as unknown as Found];
  } catch { return []; }
}

/** Dependency confusion: a package file declares a scoped dependency (@org/...) without publishConfig.registry set. */
function dependencyConfusion(file: string, folder: string, pkg: Record<string, unknown>, files: SourceFile[]): Found[] {
  const deps = { ...((pkg.dependencies ?? {}) as Record<string, string>), ...((pkg.devDependencies ?? {}) as Record<string, string>) };
  const WELL_KNOWN = new Set(["types", "typescript-eslint", "eslint", "babel", "rollup", "vitest", "vue", "angular", "nestjs", "nrwl", "nx", "storybook", "mui", "emotion", "radix-ui", "tailwindcss", "stripe", "playwright", "testing-library", "trpc", "tanstack", "apollo", "prisma", "vercel", "supabase"]);
  const scopedPrivate: string[] = [];
  for (const name of Object.keys(deps)) {
    if (!name.startsWith("@")) continue;
    const scope = name.slice(1).split("/")[0]!;
    if (WELL_KNOWN.has(scope)) continue;
    scopedPrivate.push(name);
  }
  if (!scopedPrivate.length) return [];
  const publishRegistry = ((pkg.publishConfig ?? {}) as Record<string, unknown>).registry;
  const npmrcPath = join(folder, ".npmrc");
  const npmrc = existsSync(npmrcPath) ? String(files.find((f) => f.file === `${folder}/.npmrc` || f.file.endsWith("/.npmrc"))?.text ?? "") : "";
  const hasRegistry = !!publishRegistry || /^@[^:]+:registry=/m.test(npmrc) || /^registry=/m.test(npmrc);
  if (hasRegistry) return [];
  return [{ area: "packages", severity: "warning", title: `Scoped dependencies look internal but have no private registry configured`, why: "If the same @scope/name exists on the public npm registry, an install can pull that public package instead of yours (dependency confusion).", fix: `Add "publishConfig": { "registry": "https://npm.<your-company>" } to package.json, and add "@${scopedPrivate[0]!.slice(1).split("/")[0]}:registry=…" to .npmrc.`, evidence: [`scoped packages: ${scopedPrivate.slice(0, 6).join(", ")}`, `in ${file}`], place: placeAt(files, file, 1), state: "new" as const, proof: "read" as const, more_places: [] } as unknown as Found];
}

export async function packages(root: string, all: Part[], files: SourceFile[]): Promise<AreaReport> {
  const found: Found[] = [];
  let checked = 0, message = "The project has no package-lock.json";
  for (const part of all) {
    if (!existsSync(join(part.folder, "package-lock.json"))) continue;
    const { output } = await execute(["npm", "audit", "--json"], part.folder, 90);
    let report: { vulnerabilities?: Record<string, Weakness> };
    try { report = JSON.parse(output.slice(output.indexOf("{"))); } catch { report = {}; }
    if (!report.vulnerabilities) { message = "The npm registry could not be asked"; continue; }
    checked++;
    const file = `${part.name ? `${part.name}/` : ""}package.json`;
    if (Object.keys(report.vulnerabilities).length) found.push(describeAudit(report.vulnerabilities, file, part.name, files));
    found.push(...dependencyConfusion(file, part.folder, part.pkg as Record<string, unknown>, files));
  }
  // Python
  const pyFound = await pipAudit(root, files);
  if (pyFound.length) { found.push(...pyFound); checked++; }
  return area("packages", found, checked, "No known weaknesses", message);
}
