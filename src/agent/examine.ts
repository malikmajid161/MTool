import { verifyFindings } from "./verify.ts";
import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, posix as p, resolve } from "node:path";
import type { ExaminationEvent, Examination, ExaminationStep, ExaminedProblem, RiskFile, StepReason } from "../../contracts/examination.ts";
import type { AreaResult } from "../../contracts/health.ts";
import { interfaceReport } from "../health/interface.ts";
import { database, delivery, documents, reliability, structure } from "../health/signals.ts";
import { ANY_CODE, isTest, placeAt, readSource, type SourceFile } from "../health/source.ts";
import { redact } from "./redact.ts";
import { lint, packages, security, tests, types, type AreaReport, type Found } from "../health/tools.ts";
import { startPage } from "../page-server.ts";
import { realFolder } from "../project.ts";
import { newSiteCheck, runSiteCheck } from "../site/check.ts";
import { parseSiteRequest } from "../site/request.ts";
import { newId } from "../store.ts";
import { install, toolPython } from "../toolbox/install.ts";
import { findTool } from "../toolbox/registry.ts";
import { ToolError, type Context, type Outcome } from "../toolbox/types.ts";
import { joinCauses } from "./causes.ts";
import { readWithReceipt } from "../health/source.ts";
import { withPictures } from "../health/assets.ts";
import { unityRoot } from "./unity-scope.ts";
import { compare, keyOf, memoryPath, nameOf, recall, remember } from "./memory.ts";
import { probe, readRoutes } from "./probe.ts";
import { pythonFor, serveFolder, startNodeService, startService, workingCopy } from "./run-parts.ts";
import { blameLine } from "./blame.ts";
import { checkHardening } from "./web-hardening.ts";
import { findChecks } from "./check-command.ts";
import { execute } from "../health/tools.ts";
import { findProgram } from "../toolbox/install.ts";
import { survey } from "./survey.ts";
import { understand, type Understanding } from "./understand.ts";

const RAN = new Set(["types", "lint", "tests", "packages", "interface"]), RANK = { problem: 0, warning: 1, note: 2 };
const AREAS = ["tests", "security", "interface", "types", "database", "reliability", "packages", "lint", "delivery", "documents", "structure", "opinion"];
interface Result { problems: Found[]; area: AreaResult | null; message: string; blocked?: string; reason?: StepReason }
interface Plan { id: string; name: string; why: string; tools: string[]; /** Files that can change the result. */ looks: (file: string) => boolean; extra?: string; runs: boolean; work: () => Promise<Result> }

export const newExamination = (folder: string, runs: boolean): Examination => ({ schema_version: 1, examination_id: newId(), folder: resolve(folder), project: basename(resolve(folder)), status: "running", started_at: new Date().toISOString(), finished_at: null, runs, parts: [], steps: [], areas: [], problems: [], fixed: [], risks: [], verdict: null, summary: "Looking at the project", saved_ms: 0, limits: [], error: null });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const fromArea = async (work: AreaReport | Promise<AreaReport>): Promise<Result> => { const r = await work; return { problems: r.problems, area: r.result, message: r.result.message }; };

/** How often each file changed in the last 90 days. null without Git. */
/** Immediate subfolders that are each their own project, when the root itself is not a project — i.e. a collection. */
function collectionRoots(root: string): string[] {
  const NAMES = ["package.json", "go.mod", "Cargo.toml", "pom.xml", "build.gradle", "build.gradle.kts", "composer.json", "Gemfile", "pyproject.toml", "requirements.txt", "pubspec.yaml"];
  const isProject = (dir: string) => { try { return NAMES.some((n) => existsSync(join(dir, n))) || readdirSync(dir).some((f) => /\.(csproj|fsproj|sln)$/.test(f)); } catch { return false; } };
  if (isProject(root)) return []; // the root is itself a project, so it is not a collection
  let kids: string[] = []; try { kids = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules").map((d) => d.name); } catch { return []; }
  const projects = kids.filter((k) => isProject(join(root, k)));
  return projects.length >= 2 ? projects : [];
}

async function changes(root: string): Promise<Map<string, number> | null> {
  const text = await new Promise<string | null>((done) => execFile("git", ["log", "--since=90.days", "--name-only", "--format=", "--relative", "--", "."], { cwd: root, maxBuffer: 50_000_000, timeout: 20_000, windowsHide: true }, (e, out) => done(e ? null : out)));
  if (text === null) return null;
  const all = new Map<string, number>();
  for (const f of text.split("\n").filter(Boolean)) all.set(f, (all.get(f) ?? 0) + 1);
  return all;
}

/** Files that some test reaches through its imports, directly or through other files. */
export function reachedByTests(files: SourceFile[]): Set<string> {
  const names = new Set(files.map((f) => f.file)), reached = new Set<string>(), open = files.filter((f) => isTest(f.file)).map((f) => f.file), by = new Map(files.map((f) => [f.file, f]));
  const find = (from: string, to: string): string[] => {
    if (!to.startsWith(".")) return [];
    const path = p.normalize(p.join(p.dirname(from), to)), plain = path.replace(/\.[cm]?js$/, "");
    return [path, ...[".ts", ".tsx", ".js", ".jsx", ".mjs"].flatMap((e) => [plain + e, `${plain}/index${e}`])].filter((x) => names.has(x)).slice(0, 1);
  };
  while (open.length) {
    const file = open.pop()!;
    if (reached.has(file)) continue;
    reached.add(file);
    const text = by.get(file)!.text;
    for (const m of text.matchAll(/(?:from\s+|import\s*\(?\s*|require\(\s*)["']([^"']+)["']/g)) open.push(...find(file, m[1]!));
    if (file.endsWith(".py")) for (const m of text.matchAll(/^\s*(?:from\s+([\w.]+)\s+import\s+([\w, ]+)|import\s+([\w.]+))/gm)) {
      const base = (m[1] ?? m[3])!.replace(/^\.+/, "").replaceAll(".", "/"), ends = [`${base}.py`, ...(m[2] ?? "").split(",").map((x) => `${base ? `${base}/` : ""}${x.trim()}.py`)];
      open.push(...files.filter((f) => ends.some((e) => f.file === e || f.file.endsWith(`/${e}`)) && f.file.split("/")[0] === file.split("/")[0]).map((f) => f.file));
    }
  }
  return reached;
}

/** Runs one tool of the toolbox outside of the interface. */
async function useTool(id: string, inputs: Record<string, string>, project: string, say: (t: string) => void): Promise<Outcome> {
  const tool = findTool(id)!, folder = join(tmpdir(), `mtool-step-${newId()}`);
  if (tool.needs && "packages" in tool.needs) await install(tool, say);
  await mkdir(folder, { recursive: true });
  const never = () => { throw new ToolError("This tool cannot be used here"); };
  return tool.run({ inputs: { ...Object.fromEntries(tool.fields.map((f) => [f.name, f.default])), ...inputs }, project, folder, say, npm: never, python: toolPython(tool), program: never, serve: never as Context["serve"], onStop: () => {} });
}

function makePlan(u: Understanding, files: SourceFile[], root: string, copy: () => Promise<string>, say: (t: string, shot?: string) => void, limits: string[], captures?: {folder:string; ids:string[]}): Plan[] {
  const code = (f: string) => /\.([cm]?[jt]sx?|vue|svelte)$/.test(f), json = (f: string) => /(package|tsconfig[^/]*)\.json$/.test(f), any = () => true, plan: Plan[] = [];
  const add = (x: Plan) => plan.push(x), day = new Date().toISOString().slice(0, 10);
  add({ id: "security", name: "Secrets and dangerous code", why: "Every project", tools: ["Mtool"], looks: any, runs: false, work: () => fromArea(security(root, files)) });
  add({ id: "reliability", name: "Hidden errors and missing time limits", why: "Every project", tools: ["Mtool"], looks: any, runs: false, work: () => fromArea(reliability(files)) });
  // Queries live in code as often as in .sql files, so either one is a reason to look.
  const schema = files.some((f) => f.file.endsWith(".sql")), queries = files.some((f) => ANY_CODE.test(f.file) && /\b(SELECT\b[\s\S]{0,400}?\bFROM|INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+\w+\s+SET)\b/i.test(f.text));
  if (schema || queries) add({ id: "database", name: "Database schema and queries", why: schema ? "The project has SQL files" : "The code contains SQL", tools: ["Mtool"], looks: any, runs: false, work: () => fromArea(database(files)) });
  add({ id: "structure", name: "Structure", why: "Every project", tools: ["Mtool"], looks: any, runs: false, work: () => fromArea(withPictures(structure(files), root, files)) });
  add({ id: "delivery", name: "Delivery and documents", why: "Every project", tools: ["Mtool"], looks: any, runs: false, work: async () => { const a = await delivery(root, u.packages, files), b = await documents(root, u.packages); return { problems: [...a.problems, ...b.problems], area: a.result, message: `${a.result.message}. ${b.result.message}` }; } });
  const at = async (root: string) => u.packages.map((x) => ({ ...x, folder: join(root, x.name) }));
  if (u.packages.length) {
    if (existsSync(join(root, "package-lock.json"))) add({ id: "packages", name: "Known weaknesses of packages", why: "The project uses npm packages. Asked once a day", tools: ["npm"], looks: json, extra: day, runs: false, work: () => fromArea(packages(root, u.packages, files)) });
    if (files.some((f) => /(^|\/)tsconfig[^/]*\.json$/.test(f.file))) add({ id: "types", name: "Types", why: "The project uses TypeScript", tools: ["TypeScript"], looks: (f) => code(f) || json(f), runs: true, work: async () => { const c = await copy(); return fromArea(types(c, await at(c), files)); } });
    if (u.packages.some((x) => /eslint/.test(JSON.stringify(x.pkg.devDependencies ?? {})))) add({ id: "lint", name: "The project's own rules", why: "The project uses ESLint", tools: ["ESLint"], looks: (f) => code(f) || json(f), runs: true, work: async () => { const c = await copy(); return fromArea(lint(c, await at(c), files)); } });
    if (u.packages.some((x) => x.pkg.scripts?.test)) add({ id: "tests", name: "The project's own tests", why: "The project has a test command", tools: ["Vitest", "npm test"], looks: (f) => !f.endsWith(".md") && !f.endsWith(".py"), runs: true, work: async () => { const c = await copy(); return fromArea(tests(c, await at(c), files, say)); } });
  }
  // Other languages: run the project's own check (go test, cargo test, mvn test, dotnet test, ...).
  // JavaScript tests and Python tests already have their own steps above, so skip those.
  const checks = findChecks(root).filter((c) => c.kind === "test" && !/^(JavaScript|TypeScript|Python)/.test(c.language));
  const byLanguage = new Map(checks.map((c) => [c.language, c] as const)); // one check per language, the strongest
  for (const check of byLanguage.values()) add({ id: check.id, name: `The project's own ${check.language} tests`, why: `The project ships a ${check.language} test command (${check.command.join(" ")})`, tools: [check.command[0]!], looks: any, runs: true, work: async () => {
    if (!findProgram([check.needs])) return { problems: [], area: null, message: "", blocked: `${check.needs} is not installed, so Mtool cannot run these tests here`, reason: "missing_packages" };
    const c = await copy(), where = check.cwd === "." ? c : p.join(c, check.cwd);
    const r = await execute(check.command, where, 300);
    if (r.late) return { problems: [], area: null, message: "timed out", blocked: `The ${check.language} tests did not finish in 5 minutes`, reason: "failed_to_start" };
    const failed = r.code !== 0;
    const problem: Found = { area: "tests", severity: "problem", title: `The project's own ${check.language} tests fail`, why: `Mtool ran ${check.command.join(" ")} in a copy and it exited with code ${r.code}`, fix: "Open the failing tests and fix what they report. A fix is proven when this command passes again.", place: null, evidence: [redact(r.output.trim().split("\n").slice(-25).join("\n").slice(0, 1500))], more_places: [] };
    return { problems: failed ? [problem] : [], area: { area: "tests", status: failed ? "problems" : "good", message: failed ? `${check.language} tests fail (exit ${r.code})` : `${check.language} tests pass` }, message: failed ? "tests fail" : "tests pass" };
  } });
  for (const s of u.services) {
    const name = p.normalize(s.folder.slice(root.length + 1).replaceAll("\\", "/")) || ".", inside = (f: string) => name === "." || f.startsWith(`${name}/`), area = (status: AreaResult["status"], message: string): AreaResult => ({ area: "tests", status, message });
    if (s.tests) add({ id: `pytest:${name}`, name: `Python tests of ${name}`, why: "The service has tests", tools: ["pytest"], looks: inside, extra: s.requirements ?? "", runs: true, work: async () => {
      const python = await pythonFor(s); if ("blocked" in python) return { problems: [], area: null, message: "", blocked: python.blocked, reason: s.kind === "Django" ? "unsupported" : "missing_packages" };
      const c = await copy(), check = await useToolWith("pytest", { path: name }, c, python.python, say);
      return { problems: (check.problems ?? []), area: area(check.outcome === "failed" ? "problems" : "good", check.summary), message: check.summary };
    } });
    add({ id: `probe:${name}`, name: `Attacks on ${name === "." ? "the service" : name}, each one proven`, why: "The service takes input from visitors. Mtool proves a weakness with two answers before it reports it", tools: ["Mtool prober"], looks: inside, extra: s.requirements ?? "", runs: true, work: async () => {
      if (s.fixed) return { problems: [], area: null, message: "", reason: "unsafe", blocked: `${s.fixed} always connects to one fixed database. The service was not started` };
      const python = await pythonFor(s); if ("blocked" in python) return { problems: [], area: null, message: "", blocked: python.blocked, reason: s.kind === "Django" ? "unsupported" : "missing_packages" };
      const c = await copy(), app = await startService(s, join(c, name), python.python).catch((e: Error) => e);
      if (app instanceof Error) return { problems: [], area: null, message: "", blocked: app.message, reason: "failed_to_start" };
      try { const routes = readRoutes(files, name === "." ? "" : `${name}/`); if (!routes.length) return { problems: [], area: { area: "security", status: "good", message: "No routes with visitor input were found" }, message: "No routes found" };
        const r = await probe(app.url, routes, files, join(c, name), say); const hard = await checkHardening(app.url); const probs = [...r.problems, ...hard.problems].map((x) => ({ ...x, title: `${name === "." ? "" : `${name}: `}${x.title}` })); return { problems: probs, area: { area: "security", status: probs.length ? "problems" : "good", message: `${r.answered} of ${routes.length} routes answered, ${probs.length} proven weaknesses` }, message: `${routes.length} routes, ${probs.length} proven weaknesses${r.silent.length ? `, ${r.silent.length} did not answer` : ""}` }; } finally { await app.stop(); }
    } });
    if (s.kind === "FastAPI") add({ id: `api:${name}`, name: `Strange requests to ${name}`, why: "The service describes its own API, so requests can be invented", tools: ["Schemathesis"], looks: inside, extra: s.requirements ?? "", runs: true, work: async () => {
      if (s.fixed) return { problems: [], area: null, message: "", reason: "unsafe", blocked: `${s.fixed} always connects to one fixed database. The service was not started, because it could change real data` };
      const python = await pythonFor(s); if ("blocked" in python) return { problems: [], area: null, message: "", blocked: python.blocked, reason: s.kind === "Django" ? "unsupported" : "missing_packages" };
      const app = await startService(s, join(await copy(), name), python.python).catch((e: Error) => e);
      if (app instanceof Error) return { problems: [], area: null, message: "", blocked: app.message, reason: "failed_to_start" };
      try { const r = await useTool("schemathesis", { schema: `${app.url}/openapi.json`, url: app.url, examples: "15" }, root, say); const nothing = r.outcome === "info"; return { problems: (r.problems ?? []).map((x) => ({ ...x, area: "reliability", title: `${name}: ${x.title}` })), area: { area: "reliability", status: r.outcome === "failed" ? "problems" : nothing ? "not_checked" : "good", message: nothing ? `No API operations could be tested — ${r.summary}` : r.summary }, message: nothing ? "nothing tested" : r.summary }; } finally { await app.stop(); }
    } });
  }
  for (const s of u.services.filter((x) => x.kind !== "FastAPI")) {
    const name = p.normalize(s.folder.slice(root.length + 1).replaceAll("\\", "/")) || ".", label = name === "." ? "the service" : name;
    add({ id: `start:${name}`, name: `Does ${label} start and answer?`, why: `The project has a ${s.kind} service${s.database ? ` with ${s.database}` : ""}`, tools: ["Mtool"], looks: (f) => name === "." || f.startsWith(`${name}/`), extra: s.requirements ?? "", runs: true, work: async () => {
      if (s.fixed) return { problems: [], area: null, message: "", reason: "unsafe", blocked: `${s.fixed} always connects to one fixed database. The service was not started, because it could change real data` };
      const python = await pythonFor(s); if ("blocked" in python) return { problems: [], area: null, message: "", blocked: python.blocked, reason: s.kind === "Django" ? "unsupported" : "missing_packages" };
      const app = await startService(s, join(await copy(), name), python.python).catch((e: Error) => e);
      if (app instanceof Error) return { problems: [], area: null, message: "", blocked: app.message, reason: "failed_to_start" };
      try { const r = await fetch(app.url, { signal: AbortSignal.timeout(15_000), redirect: "manual" }), bad = r.status >= 500; return { problems: bad ? [{ area: "reliability", severity: "problem", title: `The first page of ${label} answers with ${r.status}`, why: "A visitor sees an error first.", fix: s.database ? `It was started without your ${s.database}. If the page needs it, show a clear message when the database is away.` : "Read the log of the service for this request.", place: null, evidence: [redact((await r.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300))], more_places: [] }] : [], area: { area: "reliability", status: bad ? "problems" : "good", message: `It starts and answers with ${r.status}` }, message: `It starts and answers with ${r.status}` }; } finally { await app.stop(); }
    } });
  }
  for (const s of u.services.filter((x) => !x.requirements)) {
    const name = p.normalize(s.folder.slice(root.length + 1).replaceAll("\\", "/")) || ".", file = `${name === "." ? "" : `${name}/`}${s.app.split(":")[0]!.replaceAll(".", "/")}.py`;
    add({ id: `needs:${name}`, name: "Does the project say what it needs?", why: "A Python service without requirements.txt", tools: ["Mtool"], looks: (f) => f.endsWith(".py"), extra: s.imports.join(), runs: false, work: async () => ({ message: "requirements.txt is missing", area: { area: "delivery", status: "problems", message: "requirements.txt is missing" }, problems: [{ area: "delivery", severity: "problem", title: "Nobody can install this service, because requirements.txt is missing", why: "It works only on a computer where the packages happen to be there.", fix: `Write requirements.txt with these lines, taken from the imports: ${s.imports.join(", ")}`, place: placeAt(files, file, 1), evidence: [`Imported packages: ${s.imports.join(", ")}`], more_places: [] }] }) });
  }
  for (const site of u.sites) {
    // Match an explicit Flask static directory to its own entry point, never an unrelated service.
    const owners = u.services.filter(s => {
      if (s.kind !== "Flask") return false;
      const entry = join(s.folder, s.app.split(":")[0]!.replaceAll(".", "/") + ".py");
      const source = files.find(f => resolve(root, f.file) === entry)?.text ?? "";
      const directory = /\bFlask\s*\([^)]*?\bstatic_folder\s*=\s*["']([^"']+)["']/.exec(source)?.[1];
      return directory && resolve(entry, "..", directory) === site.folder &&
        /@\w+\.(?:route|get)\(\s*["']\/["']/.test(source);
    });
    const owner = owners.length === 1 ? owners[0] : undefined;
    add({
      id: `site:${site.name}`, name: `The pages in ${site.name === "." ? "the project" : site.name} in a real browser`,
      why: owner ? "Flask serves this folder" : "The project has HTML pages without a build",
      tools: ["Playwright", "axe"], looks: any, runs: true,
      work: async () => {
        const c = await copy();
        let app: Awaited<ReturnType<typeof serveFolder>>;
        if (owner) {
          if (owner.fixed) return { problems: [], area: null, message: "", reason: "unsafe", blocked: "The Flask service uses a fixed database. The browser check was not run." };
          const python = await pythonFor(owner);
          if ("blocked" in python) return { problems: [], area: null, message: "", reason: "missing_packages", blocked: python.blocked };
          app = await startService(owner, join(c, owner.folder.slice(root.length + 1)), python.python);
        } else {
          app = await serveFolder(join(c, site.name));
        }
        try {
          const request = parseSiteRequest({ url: app.url, allowed: true, max_pages: 12, flows: [] });
          const check = await runSiteCheck(newSiteCheck(request), request, captures?.folder ?? join(tmpdir(), `mtool-page-${newId()}`), e => { if (e.type === "progress") say(e.step, e.shot); });
          captures?.ids.push(check.site_check_id);
          const first = check.pages[0];
          const requests = check.pages.reduce((total, page) => total + page.metrics.requests, 0);
          const context = `${owner ? "Flask" : "Static files"} · ${plural(requests, "browser request")}`;
          if (check.status !== "finished" || !first || first.error || !first.status)
            return { problems: [], area: null, message: "", reason: "failed", blocked: `${context}. The browser could not complete the page check.` };
          if (owner && (first.status === 401 || first.status === 403 || /\/(?:login|sign[-_]?in)(?:\/|$)/i.test(new URL(first.url).pathname))) {
            const blocked = `${context}. Sign-in required. ${first.status === 401 || first.status === 403 ? "Access denied" : "The browser reached the login page"} (HTTP ${first.status}). Protected pages and their API calls were not tested.`;
            return { problems: [], area: { area: "interface", status: "not_checked", message: blocked }, message: blocked, blocked, reason: "unsupported" };
          }
          let incomplete = "";
          if (!owner) {
            // A static host can establish a missing local asset, but cannot answer application requests.
            const all = check.findings.length;
            check.findings = check.findings.filter(f => {
              if (f.category !== "failed_request") return true;
              const url = f.evidence[0]?.text.split(/:\s/)[0];
              if (!url || !URL.canParse(url)) return false;
              const target = new URL(url);
              return target.origin === new URL(app.url).origin && !/^\/api(?:\/|$)/i.test(target.pathname) &&
                /\.(?:css|[cm]?js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|avif|html?)$/i.test(target.pathname);
            });
            if (all > check.findings.length) incomplete = `${plural(all - check.findings.length, "request failure")} on a static server. These requests were not verified against an application server.`;
          }
          const report = await fromArea(interfaceReport(check, "", files, root));
          report.message = `${context}. ${report.message}`;
          if (incomplete) {
            report.blocked = report.message + " " + incomplete;
            report.reason = "unsupported";
            if (report.area && report.area.status === "good") report.area.status = "not_checked";
          }
          if (report.area) report.area.message = report.blocked ?? report.message;
          return report;
        } finally { await app.stop(); }
      },
    });
  }
  for (const n of u.nodeServices) {
    const name = n.name, inside = (f: string) => name === "." || f.startsWith(`${name}/`);
    add({ id: `node:${name}`, name: `Attacks on ${name === "." ? "the service" : name}, each one proven`, why: `The project has a Node service${n.database ? ` with ${n.database}` : ""}. Mtool proves a weakness with two answers before it reports it`, tools: ["Mtool prober"], looks: inside, runs: true, work: async () => {
      if (!existsSync(join(n.folder, "node_modules")) && !existsSync(join(root, "node_modules"))) return { problems: [], area: null, message: "", reason: "missing_packages", blocked: 'The packages are not installed. Run "npm install" in the project first' };
      const c = await copy(), app = await startNodeService(join(c, name === "." ? "" : name), n.start).catch((e: Error) => e);
      if (app instanceof Error) return { problems: [], area: null, message: "", blocked: app.message, reason: "failed_to_start" };
      try { const routes = readRoutes(files, name === "." ? "" : `${name}/`); if (!routes.length) return { problems: [], area: { area: "security", status: "good", message: "No routes with visitor input were found" }, message: "No routes found" };
        const r = await probe(app.url, routes, files, join(c, name === "." ? "" : name), say); const hard = await checkHardening(app.url); const probs = [...r.problems, ...hard.problems].map((x) => ({ ...x, title: `${name === "." ? "" : `${name}: `}${x.title}` })); return { problems: probs, area: { area: "security", status: probs.length ? "problems" : "good", message: `${r.answered} of ${routes.length} routes answered, ${probs.length} proven weaknesses` }, message: `${routes.length} routes, ${probs.length} proven weaknesses${r.silent.length ? `, ${r.silent.length} did not answer` : ""}` }; } finally { await app.stop(); }
    } });
  }
  for (const page of u.pages) add({ id: `page:${page.name || "."}`, name: `The page ${page.name || basename(root)} in a real browser`, why: "The project has a page. It is opened with its own packages", tools: ["Playwright", "axe", "React inspector"], looks: (f) => !f.endsWith(".py") && !f.endsWith(".md") && !isTest(f), runs: true, work: async () => {
    if (!existsSync(join(page.folder, "node_modules")) && !existsSync(join(root, "node_modules"))) return { problems: [], area: null, message: "", blocked: 'The packages are not installed. Run "npm install" in the project first' };
    const c = await copy();
    let service: { url: string; stop: () => Promise<void> } | null = null;
    // The page gets the first service that can be started. Without one, answers that are missing say nothing about the page.
    for (const s of u.services) { if (service || s.fixed) continue; const python = await pythonFor(s); if (!("blocked" in python)) service = await startService(s, join(c, s.folder.slice(root.length + 1)), python.python).catch(() => null); }
    const urls = [...new Set(files.filter((f) => f.file.startsWith(page.name ? `${page.name}/` : "") && [".ts", ".tsx", ".js", ".jsx"].includes(extname(f.file))).flatMap((f) => f.text.match(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+/g) ?? []))];
    let app: Awaited<ReturnType<typeof startPage>> | undefined;
    try {
      app = await startPage({ folder: page.name || ".", start: ["npx", "vite", "--port", "{port}", "--strictPort", "--host", "127.0.0.1"], api_urls: urls }, c, service?.url ?? "http://127.0.0.1:9", {}, 90_000);
      say("Opening the page in a browser · "+new URL(app.url).origin);
      const request = parseSiteRequest({ url: app.url, allowed: true, max_pages: 12, flows: [] }), check = await runSiteCheck(newSiteCheck(request), request, captures?.folder ?? join(tmpdir(), `mtool-page-${newId()}`), (e) => { if (e.type === "progress") say(e.step, e.shot); });
          captures?.ids.push(check.site_check_id);
      // The dev server's own error window is not part of the page.
      check.findings = check.findings.filter((f) => !/vite-error-overlay/.test(JSON.stringify(f)));
      if (!service) { const all = check.findings.length; check.findings = check.findings.filter((f) => f.category !== "failed_request" && !/ERR_|fetch|50[24]|network/i.test(f.title)); if (check.findings.length < all) limits.push(`${page.name || "The page"}: ${plural(all - check.findings.length, "failed request")} not counted, because no server of the project could be started`); }
      const report = await fromArea(interfaceReport(check, "", files, c));
      const inside = await useTool("react", { url: app.url }, root, say).catch(() => null);
      return { ...report, problems: [...report.problems, ...(inside?.problems ?? [])] };
    } catch (e) { return { problems: [], area: null, message: "", blocked: (e as Error).message, reason: "failed_to_start" }; } finally { await app?.stop(); await service?.stop(); }
  } });
  return plan;
}
async function useToolWith(id: string, inputs: Record<string, string>, project: string, python: string, say: (t: string) => void): Promise<Outcome> {
  const tool = findTool(id)!, folder = join(tmpdir(), `mtool-step-${newId()}`), never = () => { throw new ToolError("This tool cannot be used here"); };
  // pytest itself comes from Mtool only when the service does not bring it.
  const { execute } = await import("../health/tools.ts");
  if ((await execute([python, "-c", "import pytest"], project, 60)).code !== 0) { const r = await execute([python, "-m", "pip", "install", "-q", "--disable-pip-version-check", "pytest==9.2.0", "httpx"], project, 300); if (r.code !== 0) throw new ToolError("pytest is not installed in the service's Python"); }
  await mkdir(folder, { recursive: true });
  return tool.run({ inputs: { ...Object.fromEntries(tool.fields.map((f) => [f.name, f.default])), ...inputs }, project, folder, say, npm: never, python, own_python: true, program: never, serve: never as Context["serve"], onStop: () => {} });
}

/** Places that several independent areas point to, together with how often a file changes and whether a test reaches it. */
export function findRisks(problems: ExaminedProblem[], files: SourceFile[], changed: Map<string, number> | null): RiskFile[] {
  const tested = reachedByTests(files), hasTests = files.some((f) => isTest(f.file)), by = new Map<string, ExaminedProblem[]>();
  for (const x of problems) for (const f of new Set([x.place?.file, ...x.more_places.map((m) => m.file)])) if (f && !isTest(f)) by.set(f, [...(by.get(f) ?? []), x]);
  return [...by].map(([file, list]): RiskFile & { score: number } => {
    const areas = [...new Set(list.map((x) => x.area))], n = changed?.get(file) ?? (changed ? 0 : null), known = !hasTests || tested.has(file);
    const reason = [`${plural(list.length, "finding")} from ${plural(areas.length, "area")}`, ...(n ? [`changed ${plural(n, "time")} in 90 days`] : []), ...(known ? [] : ["no test reaches it"])].join(", ");
    return { file, problems: list.length, areas, changes: n, tested: known, reason, score: areas.length * 3 + list.length + Math.min(n ?? 0, 10) / 2 + (known ? 0 : 3) };
  }).filter((r) => r.areas.length > 1 || r.problems > 2 || (r.changes ?? 0) > 4).sort((a, b) => b.score - a.score).slice(0, 10).map(({ score: _, ...r }) => r);
}

/** Looks at a whole project. Never throws and never changes the project. */
/** Runs one step of the plan against a folder, for the fix engine. Returns the problems of that step alone. */
export async function runOneStep(folder: string, stepId: string, runs: boolean, baseCopy?: string): Promise<{ found: boolean; blocked: string | null; problems: Found[] }> {
  const root = realFolder(folder), files = await readSource(root), u = await understand(root), limits: string[] = [];
  let made: Awaited<ReturnType<typeof workingCopy>> | undefined;
  const copy = async () => { if (baseCopy) return baseCopy; made ??= await workingCopy(root); return made.root; };
  try {
    const step = makePlan(u, files, root, copy, () => {}, limits).find((x) => x.id === stepId);
    if (!step) return { found: false, blocked: "This step no longer exists", problems: [] };
    if (step.runs && !runs) return { found: false, blocked: "This step needs permission to run code", problems: [] };
    let result: Result;
    try { result = await step.work(); } catch (error) { return { found: false, blocked: (error as Error).message, problems: [] }; }
    if (result.blocked) return { found: false, blocked: result.blocked, problems: result.problems };
    const joined = joinCauses(result.problems.map((problem) => ({ step: stepId, problem })), root, files, u.packages.map((x) => x.name).filter(Boolean));
    return { found: true, blocked: null, problems: joined.map((j) => j.problem) };
  } finally { if (made && !baseCopy) await made.remove(); }
}

export async function examine(e: Examination, output: string, onEvent: (x: ExaminationEvent) => void = () => {}, options: { sitesFolder?:string; fresh?: boolean; memory?: string; signal?: AbortSignal; ai?: boolean } = {}): Promise<Examination> {
  const say = (step: string, shot?: string) => onEvent({ type: "progress", step, at: new Date().toISOString(), ...(shot && options.sitesFolder && { shot }) }), root = realFolder(e.folder), path = options.memory ?? (unityRoot(root) ? memoryPath(root)+".unity-v2" : memoryPath(root)), now = new Date().toISOString();
  let copied: Promise<Awaited<ReturnType<typeof workingCopy>>> | undefined;
  try {
    say("Reading the project");
    const {files,receipt}=await readWithReceipt(root);
    e.sourceReceipt=receipt;
    say(`Read ${files.length} source files from ${receipt.seen} files encountered`);
    const memory = await recall(path), u = await understand(root);
    e.parts = u.parts;
    say("Reading what the project is made of");
    e.survey = await survey(root).catch(() => undefined);
    // A project Mtool cannot read line by line (Go, Rust, Java, ...) is still a project if it ships a check or the companion saw code.
    if (!files.length && !findChecks(root).length && !(e.survey?.languages.length)) throw new Error("There is no source code in this folder");
    const copy = async () => { copied ??= (say("Making a copy without secrets, where everything runs"), workingCopy(root)); return (await copied).root; };
    const plan = makePlan(u, files, root, copy, say, e.limits, options.sitesFolder ? {folder:options.sitesFolder,ids:e.siteCheckIds=[]} : undefined), found: { step: string; problem: Found }[] = [], finished = new Set<string>();
    e.steps = plan.map((x): ExaminationStep => ({ id: x.id, name: x.name, why: x.why, status: "waiting", message: "", reason: null, tools: x.tools, found: 0, duration_ms: 0 }));
    // One after the other: a test, a browser and a compiler at once make a laptop unusable and results unreliable.
    for (const [i, step] of plan.entries()) {
      const shown = e.steps[i]!, looked = files.filter((f) => step.looks(f.file)), key = keyOf(step.id, looked, step.extra ?? ""), old = memory.steps[step.id];
      if (options.signal?.aborted) { shown.status = "skipped"; shown.message = "Stopped by you"; shown.reason = "stopped"; continue; }
      if (step.runs && !e.runs) { shown.status = "skipped"; shown.message = "Needs your permission to run code of the project"; shown.reason = "needs_permission"; e.limits.push(`${step.name}: not run`); continue; }
      let result: Result;
      if (old && old.key === key && !options.fresh && !step.id.startsWith("site:")) { Object.assign(shown, { status: "reused", message: old.message, duration_ms: 0 }); e.saved_ms += old.duration_ms; result = old; }
      else {
        shown.status = "running"; say(looked.length ? `${step.name} — ${looked.length} file${looked.length === 1 ? "" : "s"}` : step.name);
        const started = performance.now();
        try { result = await step.work(); } catch (error) { result = { problems: [], area: null, message: "", blocked: (error as Error).message, reason: "failed" }; }
        shown.duration_ms = Math.round(performance.now() - started);
        shown.status = result.blocked || result.area?.status === "not_checked" ? "blocked" : "done"; shown.message = result.blocked ?? result.message;
        // Something that was missing can be there next time, so only a real result is kept.
        if (shown.status === "done" && !step.id.startsWith("site:")) memory.steps[step.id] = { key, problems: result.problems, area: result.area, message: result.message, tools: step.tools, duration_ms: shown.duration_ms };
      }
      if (shown.status === "blocked") shown.reason = result.reason ?? "missing_packages";
      if (shown.status === "blocked") { e.limits.push(`${step.name}: ${shown.message}`); if (result.problems.length) shown.status = "done"; }
      else finished.add(step.id);
      // Only a step with a result looked at anything. A skipped or blocked step must not claim a file count.
      if (shown.status === "done" || shown.status === "reused") shown.checked = { files: looked.length, names: looked.slice(0, 100).map((f) => f.file) };
      shown.found = result.problems.length;
      say(step.name+" · "+shown.status+" · "+shown.found+" findings");
      if (result.area) e.areas.push(result.area);
      found.push(...result.problems.map((problem) => ({ step: step.id, problem })));
    }

    say("Connecting the results");
    found.splice(0, found.length, ...joinCauses(found, root, files, u.packages.map((x) => x.name).filter(Boolean)));
    const { states, fixed } = compare(memory, found, finished, now);
    e.fixed = fixed;
    const groups = new Map<string, { step: string; problem: Found; names: string[] }>();
    for (const { step, problem } of found) { const k = `${problem.area}/${problem.severity}/${problem.title}`, g = groups.get(k), name = nameOf(problem); if (!g) groups.set(k, { step, problem: { ...problem, more_places: [...problem.more_places] }, names: [name] }); else { g.names.push(name); if (problem.place) g.problem.more_places.push({ file: problem.place.file, line: problem.place.line }); } }
    const weight = { returned: 0, new: 1, known: 1 };
    const all = [...groups.values()].map(({ step, problem, names }): Omit<ExaminedProblem, "id" | "related"> => { const s = names.map((n) => states.get(n)!); return { ...problem, step, state: s.includes("returned") ? "returned" : s.every((x) => x === "new") ? "new" : "known", first_seen: names.map((n) => memory.problems[n]!.first_seen).sort()[0]!, proof: RAN.has(problem.area) || found.some((f) => f.problem.title === problem.title && /^(api|pytest|page|probe|node|start|site|check):/.test(f.step)) ? "ran" : "read" }; })
      .sort((a, b) => RANK[a.severity] - RANK[b.severity] || weight[a.state] - weight[b.state] || Number(a.proof === "read") - Number(b.proof === "read") || AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || b.more_places.length - a.more_places.length);
    // R008-2: a folder holding several independent projects is a collection, not one project. Root-level
    // delivery checks (README, changelog, CI) are misleading there, so suppress them and point at the projects.
    const collection = collectionRoots(root);
    const ROOT_ONLY = new Set(["The project has no README", "There is no list of changes", "No tests run when code is pushed"]);
    const kept = collection.length ? all.filter((p) => !ROOT_ONLY.has(p.title)) : all;
    if (collection.length) e.limits.push(`This folder holds ${collection.length} separate projects (${collection.slice(0, 8).join(", ")}${collection.length > 8 ? ", …" : ""}). Top-level README, changelog and CI checks were skipped because they belong to each project — examine a project on its own for an accurate report.`);
    e.problems = kept.map((x, i) => ({ ...x, id: `p${i + 1}`, related: [] }));
    for (const a of e.problems) if (a.place) a.related = e.problems.filter((b) => b !== a && b.area !== a.area && b.place?.file === a.place!.file && Math.abs(b.place.line - a.place!.line) <= 5).map((b) => b.id);
    // Tie each placed finding to the commit that last changed its line (top findings only; no-op outside a git repo).
    for (const a of e.problems.slice(0, 40)) if (a.place) { const who = blameLine(root, a.place.file, a.place.line); if (who) a.introduced = who; }
    e.risks = findRisks(e.problems, files, await changes(root));
    // Deterministic create-only fixes (README, changelog, CI) — no AI key needed, so the user can approve them anytime.
    if (!options.signal?.aborted) { const { deterministicRepairs } = await import("./repair.ts"); await deterministicRepairs(e, output).catch((err: Error) => e.limits.push(`Starter files skipped: ${err.message}`)); }
    if (options.ai && e.runs && !options.signal?.aborted) {
      const { aiState } = await import("../team/client.ts");
      if (aiState().status === "ready") { e.hadAi = true; const { generateRepairs } = await import("./repair.ts"); await generateRepairs(e, output, { calls: 0, max_calls: 18, tokens: 0, max_tokens: 300_000 }, options.signal ?? new AbortController().signal, say).catch((err: Error) => e.limits.push(`Fix suggestions stopped: ${err.message}`)); }
    }
    // Second-reading verdicts (deterministic, no AI) for every finding before we save the report.
    try {
      const { findings, total, confirmed, suspect, needs_human } = await verifyFindings(path, e.problems);
      e.problems = e.problems.map((p, i) => {
        const v = findings[i] ? { verification: { verdict: findings[i]!.verdict, reason: findings[i]!.reason } } : {};
        // When a tested repair is attached, surface the full new file content as a ready preview.
        const preview = p.repair?.verified && /^\+ create .+\n\n[\s\S]+/.test(p.repair.diff) ? { preview: { status: "ready" as const, file: p.repair.diff.match(/^\+ create (.+?) \(/)![1]!, content: p.repair.diff.split("\n\n").slice(1).join("\n\n") } } : {};
        return { ...p, ...v, ...preview };
      });
      (e as { verification?: unknown }).verification = { total, confirmed, suspect, needs_human };
    } catch { /* verifier is best-effort */ }
    await remember(path, memory);

    const count = (s: string) => e.problems.filter((x) => x.severity === s).length, news = e.problems.filter((x) => x.state === "new").length, back = e.problems.filter((x) => x.state === "returned").length;
    e.verdict = e.problems.some((x) => x.severity === "problem" && x.proof === "ran") ? "broken" : count("problem") || count("warning") ? "needs_work" : "healthy";
    e.summary = `${plural(count("problem"), "problem")}, ${plural(count("warning"), "warning")}${count("note") ? `, ${plural(count("note"), "note")}` : ""}${back ? `, ${back} came back` : ""}${Object.keys(memory.problems).length > news + fixed.length ? `, ${news} new` : ""}${fixed.length ? `, ${fixed.length} fixed since the last look` : ""}. ${e.problems[0] ? `Start with: ${e.problems[0].title}` : "Nothing was found in what was looked at"}`;
    const skipped = e.steps.filter((x) => x.status === "blocked" || x.status === "skipped").length;
    // A short look must not sound like a clean result.
    if (skipped) { e.summary += `. ${skipped} of ${plural(e.steps.length, "step")} ${e.steps.some(s => s.status === "blocked") ? "were skipped or blocked" : "did not run"}`; if (e.verdict === "healthy") e.verdict = null; }
    e.status = options.signal?.aborted ? "stopped" : "finished";
    e.limits.push("Results cover only the checks that ran. Skipped and blocked checks remain untested.");
  } catch (error) { Object.assign(e, { status: "error", summary: "The project could not be examined", error: (error as Error).message }); }
  if (copied) await copied.then((c) => c.remove(), () => {});
  e.finished_at = new Date().toISOString();
  await mkdir(join(output, e.examination_id), { recursive: true });
  await writeFile(join(output, e.examination_id, "examination.json"), JSON.stringify(e, null, 2));
  onEvent({ type: "done", step: e.summary, at: e.finished_at });
  return e;
}
