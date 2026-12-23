/**
 * MtoolBench — a reproducible benchmark. For each seeded project with known bugs,
 * it runs Mtool's agent and records which bugs it proved by running. Anyone can re-run it.
 * Optionally runs Bandit and Semgrep on the same code for comparison.
 */
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { examine, newExamination } from "../src/agent/examine.ts";

const here = dirname(fileURLToPath(import.meta.url));
interface Expect { kind: string; match: string }
interface Case { folder: string; stack: string; venv?: boolean; npm?: boolean; expect: Expect[] }
const cases = JSON.parse(await readFile(join(here, "cases.json"), "utf8")) as Case[];
const which = (p: string) => spawnSync(process.platform === "win32" ? "where" : "which", [p]).status === 0;
const bandit = which("bandit"), semgrep = which("semgrep");

const rows: string[] = [];
const totals = { mtool: 0, bandit: 0, semgrep: 0, bugs: 0 };

for (const c of cases) {
  const work = await mkdtemp(join(tmpdir(), "bench-"));
  const folder = join(work, c.folder);
  await cp(join(here, "cases", c.folder), folder, { recursive: true });
  console.error(`\n== ${c.folder} (${c.stack})`);
  try {
    if (c.venv) {
      const py = process.platform === "win32" ? "python" : "python3";
      if (spawnSync(py, ["-m", "venv", ".venv"], { cwd: folder }).status !== 0) { console.error("  (skipped: no python)"); continue; }
      const pip = join(folder, ".venv", process.platform === "win32" ? "Scripts" : "bin", "python");
      if (spawnSync(pip, ["-m", "pip", "install", "-q", "-r", "requirements.txt"], { cwd: folder }).status !== 0) { console.error("  (skipped: pip failed)"); continue; }
    }
    if (c.npm && spawnSync("npm", ["install", "--no-audit", "--no-fund", "--silent"], { cwd: folder, shell: process.platform === "win32" }).status !== 0) { console.error("  (skipped: npm failed)"); continue; }
    const e = await examine(newExamination(folder, true), join(work, "out"), () => {}, { memory: join(work, "m.json") });
    const titles = e.problems.map((p) => p.title);
    // Bandit / Semgrep for comparison, on the one code file.
    const pyFile = existsSync(join(folder, "main.py")) ? join(folder, "main.py") : "";
    const banditOut = bandit && pyFile ? spawnSync("bandit", ["-q", "-r", pyFile], { encoding: "utf8" }).stdout : "";
    const semgrepOut = semgrep && pyFile ? spawnSync("semgrep", ["--config", "auto", "--quiet", pyFile], { encoding: "utf8", cwd: folder }).stdout : "";
    for (const ex of c.expect) {
      totals.bugs++;
      const m = titles.some((t) => t.toLowerCase().includes(ex.match.toLowerCase())) && e.problems.find((p) => p.title.toLowerCase().includes(ex.match.toLowerCase()))?.proof === "ran";
      const b = /sql/i.test(ex.kind) && /B608|sql/i.test(banditOut);
      const s = /sql/i.test(ex.kind) && /sql/i.test(semgrepOut);
      if (m) totals.mtool++; if (b) totals.bandit++; if (s) totals.semgrep++;
      rows.push(`| ${c.folder} | ${ex.kind} | ${m ? "✅ proven" : "❌"} | ${bandit ? (b ? "⚠️ flag" : "❌") : "—"} | ${semgrep ? (s ? "⚠️ flag" : "❌") : "—"} |`);
      console.error(`  ${m ? "PASS" : "MISS"}  ${ex.kind}`);
    }
  } finally { await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}

const report = `# MtoolBench results

Reproducible: \`npm run bench\`. Each row is a known bug in a seeded project. "proven" means Mtool found it **and saw it happen at runtime**, with a repro command in the report. Bandit and Semgrep only read the code.

| Project | Known bug | Mtool | Bandit | Semgrep |
| --- | --- | --- | --- | --- |
${rows.join("\n")}

**Score (bugs proven at runtime): Mtool ${totals.mtool}/${totals.bugs}, Bandit ${bandit ? `${totals.bandit}/${totals.bugs}` : "not installed"}, Semgrep ${semgrep ? `${totals.semgrep}/${totals.bugs}` : "not installed"}.**

Mtool runs each project in a copy without secrets and proves bugs across browser, API and database — no coding agent required.
`;
await writeFile(join(here, "RESULTS.md"), report);
console.log(report);
process.exitCode = totals.mtool === totals.bugs ? 0 : 1;
