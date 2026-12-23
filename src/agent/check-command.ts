/**
 * Finds the project's own check — the test, build or lint command it already ships — for any language.
 * Running that check in a copy is how Mtool proves a bug and later proves a fix, without a separate
 * probe for each language. The command comes from the project's own manifest, never invented.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Check {
  /** A stable id, e.g. "check:go-test". */
  id: string;
  /** What runs, already split into program and arguments. */
  command: string[];
  /** The language or tool this check belongs to. */
  language: string;
  /** "test" is strongest for proving a fix; "build" and "lint" are weaker but still real. */
  kind: "test" | "build" | "lint";
  /** The toolchain that must be on PATH for it to run, e.g. "go". */
  needs: string;
  /** The folder the command runs in, relative to the project root. */
  cwd: string;
}

const readJson = (p: string): any => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const read = (p: string): string => { try { return readFileSync(p, "utf8"); } catch { return ""; } };

/** All checks a project ships, strongest (test) first. Static — reads manifests, runs nothing. */
export function findChecks(root: string): Check[] {
  const checks: Check[] = [];
  const has = (f: string) => existsSync(join(root, f));
  const at = (id: string, command: string[], language: string, kind: Check["kind"], needs: string, cwd = ".") => checks.push({ id, command, language, kind, needs, cwd });

  // JavaScript / TypeScript — use the scripts the project actually defines.
  const pkg = has("package.json") ? readJson(join(root, "package.json")) : null;
  if (pkg?.scripts) {
    const s = pkg.scripts as Record<string, string>;
    const runner = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm";
    const run = (name: string) => (runner === "npm" ? ["npm", "run", name] : [runner, name]);
    if (s.test && !/no test specified/i.test(s.test)) at("check:js-test", run("test"), "JavaScript/TypeScript", "test", runner);
    if (s.build) at("check:js-build", run("build"), "JavaScript/TypeScript", "build", runner);
    if (s.lint) at("check:js-lint", run("lint"), "JavaScript/TypeScript", "lint", runner);
    if (s.typecheck ?? s["type-check"]) at("check:js-types", run(s.typecheck ? "typecheck" : "type-check"), "TypeScript", "build", runner);
  }
  // Python
  if (has("pytest.ini") || has("conftest.py") || has("pyproject.toml") || existsSync(join(root, "tests")) || existsSync(join(root, "test"))) at("check:py-test", ["python3", "-m", "pytest", "-q"], "Python", "test", "python3");
  // Go
  if (has("go.mod")) { at("check:go-test", ["go", "test", "./..."], "Go", "test", "go"); at("check:go-build", ["go", "build", "./..."], "Go", "build", "go"); at("check:go-vet", ["go", "vet", "./..."], "Go", "lint", "go"); }
  // Rust
  if (has("Cargo.toml")) { at("check:rust-test", ["cargo", "test", "--quiet"], "Rust", "test", "cargo"); at("check:rust-build", ["cargo", "build", "--quiet"], "Rust", "build", "cargo"); }
  // Java — Maven or Gradle
  if (has("pom.xml")) at("check:maven-test", ["mvn", "-q", "-B", "test"], "Java", "test", "mvn");
  if (has("build.gradle") || has("build.gradle.kts")) at("check:gradle-test", [has("gradlew") ? "./gradlew" : "gradle", "test"], "Java/Kotlin", "test", has("gradlew") ? "./gradlew" : "gradle");
  // .NET — a solution or project file anywhere at the top level
  let top: string[] = []; try { top = readdirSync(root); } catch { /* unreadable */ }
  if (has("global.json") || top.some((f) => /\.(sln|csproj|fsproj)$/.test(f))) at("check:dotnet-test", ["dotnet", "test"], ".NET", "test", "dotnet");
  // PHP — Composer
  const composer = has("composer.json") ? readJson(join(root, "composer.json")) : null;
  if (composer?.scripts?.test) at("check:php-test", ["composer", "test"], "PHP", "test", "composer");
  else if (existsSync(join(root, "vendor/bin/phpunit")) || has("phpunit.xml") || has("phpunit.xml.dist")) at("check:php-phpunit", ["vendor/bin/phpunit"], "PHP", "test", "php");
  // Ruby
  if (has("Rakefile") && /task\s+:?default|:test/.test(read(join(root, "Rakefile")))) at("check:ruby-rake", ["rake", "test"], "Ruby", "test", "ruby");
  else if (existsSync(join(root, "spec")) || has(".rspec")) at("check:ruby-rspec", ["bundle", "exec", "rspec"], "Ruby", "test", "ruby");
  // Elixir, Dart, Make
  if (has("mix.exs")) at("check:elixir-test", ["mix", "test"], "Elixir", "test", "mix");
  if (has("pubspec.yaml")) at("check:dart-test", ["dart", "test"], "Dart", "test", "dart");
  if ((has("Makefile") || has("makefile")) && /^test:/m.test(read(join(root, has("Makefile") ? "Makefile" : "makefile")))) at("check:make-test", ["make", "test"], "Make", "test", "make");

  // Strongest first: a passing-or-failing test proves the most, then build, then lint.
  const rank = { test: 0, build: 1, lint: 2 };
  return checks.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

/** The single best check to prove a fix with, or null if the project ships none. */
export function bestCheck(root: string): Check | null {
  return findChecks(root)[0] ?? null;
}
