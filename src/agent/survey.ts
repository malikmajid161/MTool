import { unityRoot, generatedUnity } from "./unity-scope.ts";
/**
 * The project companion. It reads a folder of any language and reports what the project is made of:
 * its languages and frameworks, its folder layout, duplicate files, clutter, possibly unused files
 * and its git state. Nothing is run — this works for Go, Rust, Java, PHP and the rest, not only the
 * languages Mtool can start and probe.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { basename, dirname, extname, join, relative } from "node:path";
import type { Survey } from "../../contracts/examination.ts";
import { posix } from "../init/detect.ts";

/** Folders the companion does not read into, and what to call them if they are present. null = report nothing. */
const PRUNE: Record<string, string | null> = {
  ".git": null, node_modules: "dependency folder (node_modules)", ".venv": "dependency folder (.venv)", venv: "dependency folder (venv)",
  __pycache__: "Python cache", ".pytest_cache": "test cache", ".mypy_cache": "type cache", vendor: "vendored dependencies", target: "build output (target)",
  dist: "build output (dist)", build: "build output (build)", out: "build output (out)", ".next": "build output (.next)", ".nuxt": "build output (.nuxt)",
  ".turbo": "build cache", ".cache": "cache", coverage: "coverage output", "mtool-output": "Mtool output", "site-packages": "installed packages",
};

/** The most files the companion will scan. Big enough for large monorepos, capped so one huge project cannot pin the server. */
const MAX_FILES = 40_000;

/** Walks a project the way the companion sees it: everything except dependency and build folders, which it notes instead.
 * Yields to the event loop as it goes, so a long walk never freezes other requests. */
async function walkProject(root: string): Promise<{ all: string[]; pruned: { path: string; why: string }[]; truncated: boolean }> {
  const all: string[] = [], pruned: { path: string; why: string }[] = [];
  let truncated = false, since = 0;
  const unity = unityRoot(root);
  const walk = async (dir: string, left: number) => {
    if (all.length >= MAX_FILES) { truncated = true; return; }
    let entries; try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (all.length >= MAX_FILES) { truncated = true; return; }
      if (++since >= 2000) { since = 0; await new Promise((r) => setImmediate(r)); } // give other requests a turn
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (unity && dir === root && generatedUnity.has(e.name)) continue;
        if (e.name in PRUNE) { const why = PRUNE[e.name]; if (why) pruned.push({ path: posix(relative(root, full)), why }); continue; }
        if (left) await walk(full, left - 1);
      } else if (e.isFile()) all.push(full);
    }
  };
  await walk(root, 12);
  return { all, pruned, truncated };
}

/** Extension → language name. One place to read the whole landscape. */
const LANGUAGE: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", pyi: "Python", rb: "Ruby", php: "PHP", go: "Go", rs: "Rust",
  java: "Java", kt: "Kotlin", kts: "Kotlin", scala: "Scala", groovy: "Groovy", clj: "Clojure",
  c: "C", h: "C/C++ header", cpp: "C++", cc: "C++", cxx: "C++", hpp: "C++", hh: "C++",
  cs: "C#", fs: "F#", vb: "Visual Basic", swift: "Swift", m: "Objective-C", mm: "Objective-C++",
  dart: "Dart", lua: "Lua", r: "R", jl: "Julia", ex: "Elixir", exs: "Elixir", erl: "Erlang",
  hs: "Haskell", ml: "OCaml", pl: "Perl", pm: "Perl", sh: "Shell", bash: "Shell", zsh: "Shell", ps1: "PowerShell",
  sql: "SQL", graphql: "GraphQL", gql: "GraphQL", proto: "Protocol Buffers", sol: "Solidity",
  html: "HTML", htm: "HTML", css: "CSS", scss: "Sass", sass: "Sass", less: "Less", vue: "Vue", svelte: "Svelte", astro: "Astro",
  json: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML", xml: "XML", md: "Markdown", mdx: "Markdown",
  tf: "Terraform", dockerfile: "Docker", zig: "Zig", nim: "Nim", v: "V", cr: "Crystal",
};
/** Extensions that are code we might call unused if nothing refers to them. */
const SOURCE = new Set(["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "py", "rb", "php", "go", "rs", "java", "kt", "cs", "swift", "dart", "vue", "svelte", "c", "cpp", "cc", "h", "hpp"]);
/** file name (lowercased) → a framework/tool signature. */
const BY_FILE: [RegExp, string, Survey["frameworks"][number]["kind"]][] = [
  [/^next\.config\.[mc]?[jt]s$/, "Next.js", "framework"], [/^nuxt\.config\.[mc]?[jt]s$/, "Nuxt", "framework"],
  [/^vite\.config\.[mc]?[jt]s$/, "Vite", "build"], [/^svelte\.config\.[mc]?js$/, "SvelteKit", "framework"],
  [/^angular\.json$/, "Angular", "framework"], [/^remix\.config\.[mc]?js$/, "Remix", "framework"],
  [/^astro\.config\.[mc]?[jt]s$/, "Astro", "framework"], [/^gatsby-config\.[jt]s$/, "Gatsby", "framework"],
  [/^tailwind\.config\.[mc]?[jt]s$/, "Tailwind CSS", "framework"], [/^webpack\.config\.[jt]s$/, "webpack", "build"],
  [/^tsconfig\.json$/, "TypeScript", "build"], [/^babel\.config\.[jt]s$|^\.babelrc/, "Babel", "build"],
  [/^jest\.config\.[mc]?[jt]s$/, "Jest", "test"], [/^vitest\.config\.[mc]?[jt]s$/, "Vitest", "test"],
  [/^playwright\.config\.[jt]s$/, "Playwright", "test"], [/^cypress\.config\.[jt]s$/, "Cypress", "test"],
  [/^manage\.py$/, "Django", "framework"], [/^pytest\.ini$|^conftest\.py$/, "pytest", "test"],
  [/^requirements\.txt$|^pyproject\.toml$|^setup\.py$|^pipfile$/, "Python packaging", "build"],
  [/^go\.mod$/, "Go modules", "build"], [/^cargo\.toml$/, "Cargo (Rust)", "build"],
  [/^pom\.xml$/, "Maven", "build"], [/^build\.gradle(\.kts)?$/, "Gradle", "build"],
  [/^composer\.json$/, "Composer (PHP)", "build"], [/^gemfile$/, "Bundler (Ruby)", "build"],
  [/^artisan$/, "Laravel", "framework"], [/^pubspec\.yaml$/, "Flutter/Dart", "framework"],
  [/^dockerfile$|^docker-compose\.ya?ml$|^compose\.ya?ml$/, "Docker", "infra"],
  [/\.tf$/, "Terraform", "infra"], [/^\.github$/, "GitHub Actions", "infra"],
  [/^serverless\.ya?ml$/, "Serverless", "infra"], [/^vercel\.json$/, "Vercel", "infra"], [/^netlify\.toml$/, "Netlify", "infra"],
  [/^prisma$|^schema\.prisma$/, "Prisma", "database"], [/^knexfile\.[jt]s$/, "Knex", "database"],
  [/^alembic\.ini$/, "Alembic", "database"], [/^flyway\.conf$/, "Flyway", "database"],
];
/** npm dependency name → framework label. */
const BY_DEP: [RegExp, string, Survey["frameworks"][number]["kind"]][] = [
  [/^react$/, "React", "framework"], [/^react-native$/, "React Native", "framework"], [/^vue$/, "Vue", "framework"],
  [/^@angular\/core$/, "Angular", "framework"], [/^svelte$/, "Svelte", "framework"], [/^solid-js$/, "SolidJS", "framework"],
  [/^express$/, "Express", "framework"], [/^fastify$/, "Fastify", "framework"], [/^koa$/, "Koa", "framework"],
  [/^@nestjs\/core$/, "NestJS", "framework"], [/^hono$/, "Hono", "framework"], [/^electron$/, "Electron", "runtime"],
  [/^pg$/, "PostgreSQL", "database"], [/^mysql2?$/, "MySQL", "database"], [/^mongodb|mongoose$/, "MongoDB", "database"],
  [/^better-sqlite3|sqlite3$/, "SQLite", "database"], [/^redis|ioredis$/, "Redis", "database"], [/^@prisma\/client$/, "Prisma", "database"],
];
const PY_IMPORT: [RegExp, string, Survey["frameworks"][number]["kind"]][] = [
  [/\bfastapi\b/, "FastAPI", "framework"], [/\bflask\b/, "Flask", "framework"], [/\bdjango\b/, "Django", "framework"],
  [/\b(sqlalchemy|psycopg2?|asyncpg)\b/, "PostgreSQL", "database"], [/\bpymongo\b/, "MongoDB", "database"],
  [/\b(torch|tensorflow|sklearn|scikit-learn)\b/, "ML (PyTorch/TF/scikit)", "runtime"], [/\bpandas\b/, "pandas", "runtime"],
  [/\bpytest\b/, "pytest", "test"], [/\b(transformers|langchain|openai|anthropic)\b/, "LLM libraries", "runtime"],
];
/** Clutter: files that usually should not be in a repository. */
const CLUTTER: [RegExp, string][] = [
  [/(^|\/)(node_modules|\.venv|venv|__pycache__|\.pytest_cache|\.mypy_cache|target|vendor)\//, "build or dependency folder"],
  [/(^|\/)(dist|build|out|\.next|\.nuxt|\.turbo|\.cache|coverage)\//, "build output"],
  [/\.(log|tmp|temp|bak|old|orig|swp|swo)$/, "temporary or backup file"],
  [/(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/, "operating-system leftover"],
  [/(^|\/)(npm-debug\.log|yarn-error\.log|pnpm-debug\.log)$/, "package-manager error log"],
  [/\.(zip|tar|tar\.gz|tgz|rar|7z)$/, "archive committed into the repository"],
  [/\.(pyc|pyo|class|o|obj)$/, "compiled artifact"],
  [/(^|\/)\.env$|(^|\/)\.env\.(local|development|production|dev|prod)$/, "environment file (may hold secrets — should not be committed)"],
  [/tsconfig\.tsbuildinfo$/, "TypeScript build cache"],
];
const ROLE: [RegExp, string][] = [
  [/^(src|lib|app|source)$/i, "source code"], [/^(test|tests|__tests__|spec|e2e)$/i, "tests"],
  [/^(ui|frontend|client|web|views|components|pages)$/i, "user interface"],
  [/^(api|server|backend|services?)$/i, "server / API"], [/^(docs?|documentation)$/i, "documentation"],
  [/^(scripts?|tools?|bin)$/i, "scripts and tools"], [/^(contracts?|schemas?|types?|models?)$/i, "data shapes"],
  [/^(config|configs|settings)$/i, "configuration"], [/^(assets?|static|public|media|images?)$/i, "assets"],
  [/^(migrations?|db|database|sql)$/i, "database"], [/^(\.github|\.gitlab|ci|deploy|infra|k8s|terraform)$/i, "infrastructure / CI"],
  [/^(packages?|modules?|apps?)$/i, "sub-projects"], [/^(data|datasets?|fixtures?)$/i, "data"],
];
const extOf = (f: string) => (basename(f).toLowerCase() === "dockerfile" ? "dockerfile" : extname(f).slice(1).toLowerCase());

/** Strips credentials, query and fragment from a git remote so no token or password is ever returned or saved. */
function cleanRemote(raw: string): { remote: string | null; host: string | null } {
  const url = raw.trim();
  if (!url) return { remote: null, host: null };
  const scp = /^[\w.+-]+@([\w.-]+):(.+)$/.exec(url); // git@github.com:owner/repo.git
  if (scp) return { remote: `${scp[1]}/${scp[2]!.replace(/\.git$/, "")}`, host: scp[1]! };
  try { const u = new URL(url); return { remote: `${u.host}${u.pathname}`.replace(/\.git$/, ""), host: u.hostname }; } catch { return { remote: null, host: null }; }
}

/** Per-language dependency manifests. Each pulls the declared dependency names out of the manifest text,
 * then well-known ones are mapped to a framework/library label. This is how the companion reaches past the
 * top languages into Go, Rust, Java, PHP, Ruby, .NET and Dart without running anything. */
const MANIFEST: { file: RegExp; deps: (text: string) => string[]; map: [RegExp, string, Survey["frameworks"][number]["kind"]][] }[] = [
  { file: /^go\.mod$/, deps: (t) => [...t.matchAll(/([\w.\-]+(?:\/[\w.\-]+)+)\s+v\d/g)].map((m) => m[1]!),
    map: [[/gin-gonic\/gin/, "Gin", "framework"], [/labstack\/echo/, "Echo", "framework"], [/gofiber\/fiber/, "Fiber", "framework"], [/gorm\.io\/gorm/, "GORM", "database"], [/jmoiron\/sqlx|lib\/pq|jackc\/pgx/, "PostgreSQL", "database"], [/go-redis/, "Redis", "database"], [/stretchr\/testify/, "testify", "test"], [/grpc/, "gRPC", "framework"]] },
  { file: /^Cargo\.toml$/, deps: (t) => [...t.matchAll(/^\s*([\w\-]+)\s*=/gm)].map((m) => m[1]!),
    map: [[/^actix-web$/, "Actix Web", "framework"], [/^axum$/, "Axum", "framework"], [/^rocket$/, "Rocket", "framework"], [/^warp$/, "Warp", "framework"], [/^tokio$/, "Tokio", "runtime"], [/^diesel$/, "Diesel", "database"], [/^sqlx$/, "SQLx", "database"], [/^serde$/, "Serde", "runtime"]] },
  { file: /^composer\.json$/, deps: (t) => { try { const j = JSON.parse(t); return Object.keys({ ...j.require, ...j["require-dev"] }); } catch { return []; } },
    map: [[/^laravel\/framework$/, "Laravel", "framework"], [/^symfony\//, "Symfony", "framework"], [/^slim\/slim$/, "Slim", "framework"], [/^laminas\//, "Laminas", "framework"], [/^phpunit\/phpunit$/, "PHPUnit", "test"], [/^doctrine\//, "Doctrine", "database"]] },
  { file: /^Gemfile$/, deps: (t) => [...t.matchAll(/gem\s+['"]([\w\-]+)['"]/g)].map((m) => m[1]!),
    map: [[/^rails$/, "Ruby on Rails", "framework"], [/^sinatra$/, "Sinatra", "framework"], [/^rspec/, "RSpec", "test"], [/^pg$/, "PostgreSQL", "database"], [/^sidekiq$/, "Sidekiq", "runtime"]] },
  { file: /^pubspec\.yaml$/, deps: (t) => [...t.matchAll(/^\s{2}([a-z_][\w]+):/gm)].map((m) => m[1]!),
    map: [[/^flutter$/, "Flutter", "framework"], [/^dio$/, "Dio", "runtime"], [/^provider|riverpod|bloc$/, "state management", "framework"], [/^sqflite$/, "SQLite", "database"]] },
  { file: /^(pom\.xml|build\.gradle(\.kts)?)$/, deps: (t) => [...t.matchAll(/<(?:groupId|artifactId)>([\w.\-]+)<|(?:implementation|testImplementation|api|compile)\s*[("']+([\w.\-]+:[\w.\-]+)/g)].map((m) => m[1] ?? m[2] ?? ""),
    map: [[/springframework|spring-boot/, "Spring Boot", "framework"], [/junit/, "JUnit", "test"], [/hibernate/, "Hibernate", "database"], [/mockito/, "Mockito", "test"], [/jackson/, "Jackson", "runtime"], [/postgresql/, "PostgreSQL", "database"]] },
  { file: /\.(csproj|fsproj)$/, deps: (t) => [...t.matchAll(/PackageReference\s+Include="([\w.]+)"/g)].map((m) => m[1]!),
    map: [[/Microsoft\.AspNetCore|Microsoft\.NET\.Sdk\.Web/, "ASP.NET Core", "framework"], [/xunit/i, "xUnit", "test"], [/nunit/i, "NUnit", "test"], [/EntityFrameworkCore/, "Entity Framework Core", "database"], [/Npgsql/, "PostgreSQL", "database"], [/Dapper/, "Dapper", "database"]] },
  { file: /^(requirements\.txt|pyproject\.toml)$/, deps: (t) => [...t.matchAll(/^\s*["']?([A-Za-z][\w\-]+)/gm)].map((m) => m[1]!.toLowerCase()),
    map: [[/^fastapi$/, "FastAPI", "framework"], [/^flask$/, "Flask", "framework"], [/^django$/, "Django", "framework"], [/^sqlalchemy$/, "SQLAlchemy", "database"], [/^psycopg/, "PostgreSQL", "database"], [/^pytest$/, "pytest", "test"], [/^torch$|^tensorflow$/, "ML (PyTorch/TF)", "runtime"], [/^pandas$/, "pandas", "runtime"]] },
];

/** Files git tracks, as absolute paths — the real source of a repo, without its generated or downloaded files. */
function trackedFiles(root: string): string[] | null {
  const r = spawnSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 30_000 });
  if (r.status !== 0 || !r.stdout) return null;
  const rel = r.stdout.split("\0").filter(Boolean);
  return rel.length ? rel.map((p) => join(root, p)) : null;
}

/** Reads one folder and reports what it is made of. Never runs the project. */
export async function survey(root: string): Promise<Survey> {
  // On a git repo, survey the TRACKED source — not 40k generated/downloaded files that would crowd it out.
  // Tracked files that sit under a build/dependency folder are set aside as committed clutter, reported once.
  const tracked = unityRoot(root) ? null : trackedFiles(root);
  let all: string[], pruned: { path: string; why: string }[], truncated: boolean;
  if (tracked) {
    const kept: string[] = [], prunedDirs = new Map<string, string>();
    for (const f of tracked) {
      const relp = posix(relative(root, f)), segs = relp.split("/");
      const i = segs.findIndex((s) => PRUNE[s]);
      if (i >= 0) prunedDirs.set(segs.slice(0, i + 1).join("/"), PRUNE[segs[i]!]!);
      else kept.push(f);
    }
    all = kept.slice(0, MAX_FILES); pruned = [...prunedDirs].map(([path, why]) => ({ path, why })); truncated = kept.length > MAX_FILES;
  } else ({ all, pruned, truncated } = await walkProject(root));
  const rel = (f: string) => posix(relative(root, f));
  const langCount: Record<string, { files: number; lines: number }> = {};
  const frameworks: Survey["frameworks"] = [];
  const seen = new Set<string>();
  const addFramework = (name: string, kind: Survey["frameworks"][number]["kind"], where: string) => { if (!seen.has(name)) { seen.add(name); frameworks.push({ name, kind, where }); } };
  const byHash = new Map<string, { file: string; bytes: number }[]>();
  const extra: Survey["extra"] = [];
  const folders = new Set<string>();
  let totalLines = 0, totalBytes = 0, processed = 0;
  // How many files mention each identifier (one count per file), and whether a source file mentions its own name.
  const fileHits = new Map<string, number>(), selfStem = new Map<string, boolean>(), sourceFiles: string[] = [];

  for (const f of all) {
    if (++processed % 1000 === 0) await new Promise((r) => setImmediate(r)); // keep other requests responsive
    const r = rel(f), ext = extOf(f), name = basename(f).toLowerCase();
    folders.add(dirname(r));
    let info; try { info = await stat(f); } catch { continue; }
    totalBytes += info.size;
    const clutter = CLUTTER.find(([re]) => re.test(r));
    if (clutter) extra.push({ file: r, why: clutter[1], bytes: info.size });
    for (const [re, label, kind] of BY_FILE) if (re.test(name)) addFramework(label, kind, r);
    // Dependency manifests of any language: read the declared dependencies and label the well-known ones.
    const manifest = info.size < 2_000_000 ? MANIFEST.find((m) => m.file.test(name) || (name === basename(r).toLowerCase() && m.file.test(basename(r)))) : undefined;
    if (manifest) { let mt = ""; try { mt = await readFile(f, "utf8"); } catch { /* unreadable */ } if (mt) for (const dep of manifest.deps(mt)) for (const [re, label, kind] of manifest.map) if (re.test(dep)) addFramework(label, kind, r); }
    const lang = LANGUAGE[ext];
    // Read every file under the cap once (as bytes): hash it for duplicate detection, and decode
    // to text for counting, reference scanning and manifest parsing when it is code or a manifest.
    if (info.size > 0 && info.size < 5_000_000 && !clutter) {
      let buf: Buffer | undefined; try { buf = await readFile(f); } catch { /* unreadable */ }
      if (buf) {
        const h = createHash("sha1").update(buf as unknown as Uint8Array).digest("hex") + ":" + info.size;
        (byHash.get(h) ?? byHash.set(h, []).get(h)!).push({ file: r, bytes: info.size });
        if (lang || name === "package.json" || ext === "py") {
          const text = buf.toString("utf8");
          const lines = text.split("\n").length;
          if (lang) { (langCount[lang] ??= { files: 0, lines: 0 }).files++; langCount[lang].lines += lines; totalLines += lines; }
          if (name === "package.json") { try { const p = JSON.parse(text); for (const dep of Object.keys({ ...p.dependencies, ...p.devDependencies })) for (const [re, label, kind] of BY_DEP) if (re.test(dep)) addFramework(label, kind, r); } catch { /* bad json */ } }
          if (ext === "py") for (const [re, label, kind] of PY_IMPORT) if (re.test(text)) addFramework(label, kind, r);
          // Count each identifier once per file, so "referenced elsewhere" is one pass over all code, not a scan per file.
          const tokens = new Set<string>(); for (const m of text.toLowerCase().matchAll(/[a-z_][\w-]{2,}/g)) tokens.add(m[0]);
          for (const t of tokens) fileHits.set(t, (fileHits.get(t) ?? 0) + 1);
          if (SOURCE.has(ext)) { sourceFiles.push(r); selfStem.set(r, tokens.has(basename(r).replace(/\.\w+$/, "").toLowerCase())); }
        }
      }
    } else if (info.size >= 5_000_000 && !clutter && !/\.(png|jpe?g|gif|webp|mp4|mov|pdf|zip|woff2?|ttf|ico|svg)$/i.test(name)) {
      extra.push({ file: r, why: `large file (${Math.round(info.size / 1e6)} MB) — is it meant to be in the repository?`, bytes: info.size });
    }
  }
  // A source file is "possibly unused" when no OTHER file mentions its name. fileHits already counted that in one pass.
  const unreferenced: Survey["unreferenced"] = [];
  for (const f of sourceFiles) {
    const stem = basename(f).replace(/\.\w+$/, "").toLowerCase();
    if (/^(index|main|app|server|__init__|mod|lib|setup|conftest)$/.test(stem)) continue; // entry points are referenced by convention
    if (/(^|\/)(test|tests|spec|e2e|__tests__)(\/|$)/i.test(f) || /\.(test|spec)\./i.test(f)) continue; // tests run by the runner
    const others = (fileHits.get(stem) ?? 0) - (selfStem.get(f) ? 1 : 0);
    if (others <= 0) unreferenced.push({ file: f, why: `its name "${stem}" is not referenced by any other file` });
  }

  const languages = Object.entries(langCount).map(([name, c]) => ({ name, files: c.files, lines: c.lines, share: 0 }))
    .sort((a, b) => b.lines - a.lines);
  const codeLines = languages.reduce((n, l) => n + l.lines, 0) || 1;
  for (const l of languages) l.share = Math.round((l.lines / codeLines) * 100);

  const duplicates = [...byHash.values()].filter((g) => g.length > 1).map((g) => ({ bytes: g[0]!.bytes, files: g.map((x) => x.file).sort() })).sort((a, b) => b.files.length * b.bytes - a.files.length * a.bytes);

  const top = new Map<string, number>();
  for (const f of all) top.set(rel(f).split("/")[0]!, (top.get(rel(f).split("/")[0]!) ?? 0) + 1);
  const structure: Survey["structure"] = [...top.entries()].filter(([p]) => p && !p.includes(".")).map(([path, files]) => ({ path, files, role: ROLE.find(([re]) => re.test(path))?.[1] ?? "other" })).sort((a, b) => b.files - a.files).slice(0, 20);

  let git: Survey["git"] = null;
  const g = (args: string[]) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  const isRepo = g(["rev-parse", "--is-inside-work-tree"]).stdout.trim() === "true";
  if (isRepo) {
    const { remote, host } = cleanRemote(g(["remote", "get-url", "origin"]).stdout.trim());
    git = { remote, host, branch: g(["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim() || null, uncommitted: g(["status", "--porcelain"]).stdout.trim().split("\n").filter(Boolean).length, last_commit: g(["log", "-1", "--format=%h %s"]).stdout.trim() || null };
  }
  // A build-output or dependency folder that is committed to git is clutter; report it once, not file by file.
  for (const p of pruned) {
    const tracked = isRepo ? g(["ls-files", "--error-unmatch", p.path]).status === 0 : false;
    if (tracked) extra.push({ file: `${p.path}/`, why: `${p.why} committed to git — usually belongs in .gitignore`, bytes: 0 });
  }

  return { languages, frameworks, structure, duplicates: duplicates.slice(0, 50), extra: extra.slice(0, 100), unreferenced: unreferenced.slice(0, 50), git, totals: { files: all.length, folders: folders.size, lines: totalLines, bytes: totalBytes }, truncated };
}
