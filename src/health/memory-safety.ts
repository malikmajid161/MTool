/**
 * Memory-safety audit for C/C++ (via cppcheck) and Rust (via cargo clippy / cargo audit) when installed.
 * Silent when the tool is not available — no false "clean" claim.
 */
import type { SourceFile } from "./source.ts";
import type { Found } from "./tools.ts";
import { placeAt } from "./source.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

function run(argv: string[], cwd: string, timeout = 120_000): { code: number; stdout: string; stderr: string } {
  const r = spawnSync(argv[0]!, argv.slice(1), { cwd, timeout, encoding: "utf8", windowsHide: true, maxBuffer: 20_000_000 });
  return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

export async function memorySafetyChecks(root: string, files: SourceFile[]): Promise<Found[]> {
  const found: Found[] = [];
  // C/C++: cppcheck --enable=warning,style,performance,portability --template='{file}:{line}:{severity}:{id}:{message}' .
  if (files.some((f) => /\.(?:c|cc|cpp|h|hpp|cxx)$/.test(f.file))) {
    const r = run(["cppcheck", "--enable=warning,style,performance,portability", "--template={file}:{line}:{severity}:{id}:{message}", "--quiet", "."], root);
    if (r.code >= 0) {
      for (const line of r.stderr.split("\n")) {
        const m = /^(.+?):(\d+):(error|warning|style|performance|portability):([^:]+):(.+)$/.exec(line);
        if (!m) continue;
        const [, file, lineNo, sev, id, msg] = m;
        if (!file || !msg) continue;
        const severity = sev === "error" ? "problem" : sev === "warning" ? "warning" : "note";
        found.push({ area: "security", severity: severity as "problem" | "warning" | "note", title: `cppcheck ${id}: ${msg}`, why: "A memory or style issue cppcheck found in native code; several classes are exploitable (UB, buffer overflow, null deref).", fix: `Open ${file}:${lineNo} and address the cppcheck ${id} rule, or mark the line with // cppcheck-suppress ${id} if the warning is wrong.`, evidence: [`cppcheck ${id} at ${file}:${lineNo}`], place: placeAt(files, file, Number(lineNo)), state: "new" as const, proof: "ran" as const, more_places: [] } as unknown as Found);
      }
    }
  }
  // Rust: cargo clippy if Cargo.toml + cargo-audit for deps
  if (existsSync(join(root, "Cargo.toml"))) {
    const c = run(["cargo", "clippy", "--message-format=short", "--", "-D", "warnings"], root, 180_000);
    if (c.code >= 0) {
      for (const line of (c.stdout + c.stderr).split("\n")) {
        const m = /^(.+?\.rs):(\d+):(\d+):\s*(warning|error):\s*(.+)$/.exec(line);
        if (!m) continue;
        const [, file, lineNo, , sev, msg] = m;
        if (!file) continue;
        found.push({ area: "security", severity: sev === "error" ? "problem" : "warning", title: `clippy: ${msg}`, why: "Clippy found an issue in Rust source; some of its lints catch memory-safety or correctness problems.", fix: `Open ${file}:${lineNo} and address the lint, or #[allow(clippy::<name>)] if you disagree.`, evidence: [`clippy at ${file}:${lineNo}`], place: placeAt(files, file, Number(lineNo)), state: "new" as const, proof: "ran" as const, more_places: [] } as unknown as Found);
      }
    }
    const a = run(["cargo", "audit", "--json"], root, 90_000);
    if (a.code >= 0 && a.stdout.trim().startsWith("{")) {
      try {
        const report = JSON.parse(a.stdout) as { vulnerabilities?: { list?: { package?: { name: string; version: string }; advisory?: { id: string; title: string } }[] } };
        for (const v of report.vulnerabilities?.list ?? []) {
          if (!v.package || !v.advisory) continue;
          found.push({ area: "packages", severity: "problem", title: `Rust crate ${v.package.name}@${v.package.version} has a known weakness`, why: `${v.advisory.id}: ${v.advisory.title}`, fix: `Update ${v.package.name} to a fixed version. Run "cargo update -p ${v.package.name}".`, evidence: [`${v.advisory.id} at Cargo.toml`], place: placeAt(files, "Cargo.toml", 1), state: "new" as const, proof: "ran" as const, more_places: [] } as unknown as Found);
        }
      } catch { /* parse fail, drop */ }
    }
  }
  return found;
}
