import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { chromium } from "playwright-core";
import type { AxeResults } from "axe-core";
import type { SiteStep } from "../../../contracts/site.ts";
import { openBrowser } from "../../capture.ts";
import { locateMarkup, ownFile, placeAt, readSource } from "../../health/source.ts";
import { execute } from "../../health/tools.ts";
import { runFlow } from "../../site/flow.ts";
import { insideProject } from "../files.ts";
import { projectPython } from "../install.ts";
import { address, field, plural, problem, table, ToolError, type Tool } from "../types.ts";
import { readJunit } from "./api.ts";

const PAGE = field("url", "Page address", { required: true, default: "http://localhost:3000" });
const own = createRequire(import.meta.url);
/** Path of the installed browser that Playwright found. */
async function browserPath(): Promise<string> {
  if (process.env.MTOOL_BROWSER) return process.env.MTOOL_BROWSER;
  const places = process.platform === "win32" ? [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [join(d!, "Google/Chrome/Application/chrome.exe"), join(d!, "Microsoft/Edge/Application/msedge.exe")])
    : process.platform === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"] : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/microsoft-edge"];
  const found = places.find(existsSync) ?? [chromium.executablePath()].find(existsSync);
  if (!found) throw new ToolError("No browser found. Install Chrome or Edge");
  return found;
}

/** One step per line: open /path, fill Name = value, click Button, expect Text. */
export function readSteps(text: string): SiteStep[] {
  const steps = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line): SiteStep => {
    const m = /^(open|fill|click|expect)\s+(.+)$/i.exec(line), action = m?.[1]!.toLowerCase();
    if (!m) throw new ToolError(`"${line}" is not a step. Begin with open, fill, click or expect`);
    if (action === "fill") {
      const [, target, secret, value] = /^(.+?)\s*(\*)?=\s*(.*)$/.exec(m[2]!) ?? [];
      if (!target) throw new ToolError(`Write "fill Field = value" instead of "${line}"`);
      return { action: "fill", target, value: value!, ...(secret && { secret: true }) };
    }
    return { action: action === "open" ? "goto" : action === "click" ? "click" : "expect_text", target: m[2]! };
  });
  if (!steps.length) throw new ToolError("Write at least one step");
  return steps;
}

const playwright: Tool = {
  id: "playwright", number: 1, name: "Use a page like a visitor (Playwright)", group: "browser", kind: "inside", docs: "https://playwright.dev", what: "Opens pages, fills forms, presses buttons and expects texts in a real browser",
  fields: [PAGE, field("steps", "Steps", { type: "textarea", required: true, default: "open /\nexpect Welcome", help: "One per line: open /path, fill Name = value, click Button, expect Text. Write *= for a secret value" })],
  async run(c) {
    const url = address(c.inputs.url), browser = await openBrowser();
    try {
      c.say("Working in the browser");
      const r = await runFlow(browser, { name: "steps", steps: readSteps(c.inputs.steps!) }, url.href, { folder: c.folder, name: "page", url: "page.png" }, 10_000);
      const failed = r.steps.find((s) => s.outcome === "failed");
      return {
        outcome: r.outcome === "passed" ? "passed" : "failed", files: r.screenshot ? ["page.png"] : [], summary: failed ? `Stopped at: ${failed.label}` : `All ${plural(r.steps.length, "step")} worked`,
        tables: [table("Steps", ["Step", "Result", "Time (ms)"], r.steps.map((s) => [s.label, s.outcome.replace("_", " "), s.duration_ms]))],
        problems: failed ? [problem({ area: "interface", title: `${failed.label} does not work`, why: "A visitor is stopped at the same place.", fix: "Look at the picture. Correct the page, or the step if the page changed on purpose.", evidence: [failed.message] })] : [],
      };
    } finally { await browser.close(); }
  },
};

const record: Tool = {
  id: "playwright-record", number: 1, name: "Record steps (Playwright)", group: "browser", kind: "inside", serves: true, docs: "https://playwright.dev/docs/codegen", what: "Opens a browser window, and writes a Playwright test while you click",
  fields: [PAGE],
  async run(c) {
    const url = address(c.inputs.url), file = join(c.folder, "recorded.spec.js");
    const cli = join(own.resolve("playwright-core/package.json"), "..", "cli.js"), channel = /msedge/i.test(await browserPath()) ? "msedge" : "chrome";
    await c.serve(["node", cli, "codegen", "--target", "playwright-test", "--channel", channel, "-o", file, url.href], "", { seconds: 4 });
    return { outcome: "info", files: ["recorded.spec.js"], summary: "A browser window is open. Close it when you have finished. The test is saved in this result" };
  },
};

interface VitestJson { testResults: { name: string; message?: string; assertionResults: { title: string; fullName: string; status: string; duration?: number | null; failureMessages?: string[] }[] }[] }
const vitest: Tool = {
  id: "vitest", number: 2, name: "Component and function tests (Vitest and Testing Library)", group: "browser", kind: "project", docs: "https://vitest.dev", what: "Runs the tests of your project and shows the line that fails",
  needs: { type: "project", find: (p) => p.some((x) => existsSync(join(x.folder, "node_modules", "vitest"))), hint: "The project does not use Vitest. Install it with: npm i -D vitest @testing-library/react jsdom" },
  fields: [field("filter", "Only files that contain", { help: "Leave empty for all tests" })],
  async run(c) {
    if (c.inputs.filter?.startsWith("-")) throw new ToolError("Write a part of a file name");
    const entry = c.npm("vitest", "vitest.mjs"), folder = join(entry, "..", "..", ".."), out = join(c.folder, "vitest.json");
    const library = ["react", "vue", "svelte", "dom"].filter((n) => existsSync(join(folder, "node_modules", "@testing-library", n)));
    c.say("Running the tests");
    const { output, late } = await execute(["node", entry, "run", ...(c.inputs.filter ? [c.inputs.filter] : []), "--reporter=json", `--outputFile=${out}`], folder, 420);
    const text = await readFile(out, "utf8").catch(() => { throw new ToolError(late ? "The tests did not end within 7 minutes" : `Vitest gave no result. ${output.trim().slice(-500)}`); });
    const files = await readSource(c.project), results = (JSON.parse(text) as VitestJson).testResults;
    const all = results.flatMap((f) => f.assertionResults.map((t) => ({ ...t, file: relative(c.project, f.name).replaceAll("\\", "/") }))), failed = all.filter((t) => t.status === "failed");
    const broken = results.filter((f) => !f.assertionResults.length && f.message);
    const problems = failed.map((t) => {
      const message = (t.failureMessages ?? []).join("\n");
      const spot = [...message.matchAll(/((?:file:\/\/\/?)?(?:[A-Za-z]:)?[^\s()]+\.[cm]?[jt]sx?):(\d+):\d+/g)].map((m) => ({ file: ownFile(c.project, folder, m[1]!), line: Number(m[2]) })).find((s) => s.file);
      return problem({ title: `Test fails: ${t.fullName}`, why: "The code no longer does what this test promises, or the test is out of date.", fix: "Decide whether the code or the expectation is wrong, and correct that one.", place: spot ? placeAt(files, spot.file!, spot.line) : null, evidence: [message.split("\n")[0]!.slice(0, 500)] });
    });
    problems.push(...broken.map((f) => problem({ title: `${relative(c.project, f.name)} could not start`, why: "None of its tests ran.", fix: "Follow the message below.", evidence: [f.message!.slice(0, 500)] })));
    return { outcome: problems.length ? "failed" : all.length ? "passed" : "info", problems, summary: `${all.length - failed.length} of ${plural(all.length, "test")} passed${library.length ? `. Testing Library for ${library.join(", ")} is installed` : ""}`, tables: [table("Tests", ["Test", "File", "Result", "Time (ms)"], all.map((t) => [t.fullName, t.file, t.status, Math.round(t.duration ?? 0)]))] };
  },
};
const testingLibrary: Tool = {
  id: "testing-library", number: 3, name: "What a visitor can find (Testing Library)", group: "browser", kind: "inside", docs: "https://testing-library.com/docs/queries/about/", what: "Shows the best query for each button, link and field of a page, and those that nobody can find by name",
  needs: { type: "npm", packages: { "@testing-library/dom": "10.4.2" } },
  fields: [PAGE],
  async run(c) {
    const url = address(c.inputs.url), browser = await openBrowser();
    try {
      const page = await browser.newPage();
      await page.goto(url.href, { waitUntil: "load", timeout: 30_000 });
      await page.evaluate(await readFile(c.npm("@testing-library/dom", "dist/@testing-library/dom.umd.js"), "utf8"));
      const items = (await page.evaluate(`(() => { const T = window.TestingLibraryDom, all = T.queryAllByRole.bind(T, document.body);
        return ["button", "link", "textbox", "checkbox", "radio", "combobox", "spinbutton", "searchbox"].flatMap((role) => all(role).slice(0, 80).map((e) => { const q = T.getSuggestedQuery(e, "get"); let fits = 0; try { fits = q ? T["queryAllBy" + q.queryName](document.body, ...q.queryArgs).length : 0; } catch {} return { role, query: q ? q.toString() : "", named: !!q && (q.queryName !== "Role" || !!q.queryArgs[1]?.name), fits, html: e.outerHTML.slice(0, 300) }; }));
      })()`)) as { role: string; query: string; named: boolean; fits: number; html: string }[];
      const files = await readSource(c.project), nameless = items.filter((i) => !i.named);
      return { outcome: nameless.length ? "failed" : "passed", summary: `${plural(items.length, "control")} found, ${nameless.length} without a name`, tables: [table("Queries for your tests", ["Element", "Query", "Fits"], items.map((i) => [i.role, i.query || "none", i.fits]))],
        problems: nameless.map((i) => problem({ area: "interface", title: `A ${i.role} has no name`, why: "A screen reader cannot say what it does, and a test cannot find it.", fix: /button|link/.test(i.role) ? "Give it a visible text or an aria-label." : "Add a <label> for this field.", place: locateMarkup(files, i.html), evidence: [i.html] })) };
    } finally { await browser.close(); }
  },
};

const storybook: Tool = {
  id: "storybook", number: 4, name: "Components on their own (Storybook)", group: "browser", kind: "project", serves: true, docs: "https://storybook.js.org/docs", what: "Starts your Storybook and lists its stories",
  needs: { type: "project", find: (p) => p.some((x) => existsSync(join(x.folder, "node_modules", "storybook"))), hint: "The project does not use Storybook. Add it with: npm create storybook@latest" },
  fields: [],
  async run(c) {
    const base = c.npm("storybook"), folder = join(base, "..", ".."), bin = (JSON.parse(await readFile(join(base, "package.json"), "utf8")) as { bin: string | Record<string, string> }).bin;
    c.say("Starting Storybook");
    const url = await c.serve(["node", join(base, typeof bin === "string" ? bin : bin.storybook!), "dev", "-p", "{port}", "--host", "127.0.0.1", "--ci", "--no-open", "--disable-telemetry"], "http://127.0.0.1:{port}", { cwd: folder, ready: "/index.json", seconds: 180 });
    const { entries } = (await (await fetch(`${url}/index.json`)).json()) as { entries: Record<string, { id: string; title: string; name: string; type: string; importPath: string }> };
    const list = Object.values(entries);
    return { outcome: "info", url, summary: `${plural(list.filter((e) => e.type === "story").length, "story").replace("storys", "stories")} at ${url}`, tables: [table("Stories", ["Component", "Story", "Kind", "File", "Address"], list.map((e) => [e.title, e.name, e.type, e.importPath, `${url}/?path=/${e.type}/${e.id}`]))] };
  },
};

const axe: Tool = {
  id: "axe", number: 5, name: "Usable for everyone (axe)", group: "browser", kind: "inside", docs: "https://github.com/dequelabs/axe-core", what: "Finds missing names, weak contrast and other barriers, with the line in your code",
  fields: [PAGE, field("part", "Only this part", { help: "CSS selector, such as #checkout. Leave empty for the whole page" })],
  async run(c) {
    const url = address(c.inputs.url), browser = await openBrowser();
    try {
      const page = await browser.newPage();
      await page.goto(url.href, { waitUntil: "load", timeout: 30_000 });
      const part = c.inputs.part?.trim();
      if (part && !(await page.locator(part).count().catch(() => 0))) throw new ToolError(`The page has no element ${part}`);
      await page.evaluate(await readFile(own.resolve("axe-core/axe.min.js"), "utf8"));
      const r = (await page.evaluate(`axe.run(${part ? JSON.stringify(part) : "document"})`)) as AxeResults, files = await readSource(c.project);
      const problems = r.violations.flatMap((v) => v.nodes.slice(0, 10).map((n) => problem({ area: "interface", severity: v.impact === "critical" || v.impact === "serious" ? "problem" : "warning", title: v.help, why: `${v.description}.`, fix: n.failureSummary?.split("\n").slice(1).map((l) => l.trim()).join(". ") || v.helpUrl, place: locateMarkup(files, n.html), evidence: [`${n.target.join(" ")}: ${n.html}`.slice(0, 500), v.helpUrl] })));
      return { outcome: problems.length ? "failed" : "passed", problems, summary: problems.length ? `${plural(r.violations.length, "rule")} broken at ${plural(problems.length, "place")}` : `${plural(r.passes.length, "rule")} checked, no barrier found. Some points need a person`, tables: [table("A person must look at", ["Rule", "Places"], r.incomplete.map((v) => [v.help, v.nodes.length]))] };
    } finally { await browser.close(); }
  },
};

interface Lhr { categories: Record<string, { title: string; score: number | null; auditRefs: { id: string }[] }>; audits: Record<string, { title: string; description: string; score: number | null; numericValue?: number; numericUnit?: string; displayValue?: string; scoreDisplayMode: string; details?: { items?: Record<string, unknown>[] } }>; runtimeError?: { message: string } }
const VITALS = { "largest-contentful-paint": ["Main content visible", 2500], "total-blocking-time": ["Time the page is blocked", 200], "cumulative-layout-shift": ["Content that jumps", 0.1], "speed-index": ["Speed index", 3400] } as const;
const lighthouse: Tool = {
  id: "lighthouse", number: 6, name: "Speed and quality (Lighthouse)", group: "browser", kind: "inside", docs: "https://developer.chrome.com/docs/lighthouse", what: "Measures speed, accessibility, good practice and search readiness, and compares them with the last run",
  needs: { type: "npm", packages: { lighthouse: "13.9.1" } },
  fields: [PAGE, field("device", "Device", { type: "select", options: ["mobile", "desktop"], default: "mobile" }), field("minimum", "Speed must reach", { type: "number", default: "80", help: "0 to 100" })],
  async run(c) {
    const url = address(c.inputs.url), out = join(c.folder, "lighthouse.json"), desktop = c.inputs.device === "desktop", minimum = Number(c.inputs.minimum) || 0;
    c.say("Measuring the page. This takes about 30 seconds");
    const root = process.getuid?.() === 0 ? " --no-sandbox" : "";
    const { output } = await execute(["node", c.npm("lighthouse", "cli/index.js"), url.href, "--output=json", `--output-path=${out}`, `--chrome-flags=--headless=new${root}`, "--quiet", "--no-enable-error-reporting", ...(desktop ? ["--preset=desktop"] : [])], c.folder, 180, { CHROME_PATH: await browserPath() });
    const r = JSON.parse(await readFile(out, "utf8").catch(() => { throw new ToolError(`Lighthouse gave no result. ${output.trim().slice(-400)}`); })) as Lhr;
    if (r.runtimeError) throw new ToolError(`Lighthouse could not measure the page: ${r.runtimeError.message}`);
    const history = join(c.folder, "..", "lighthouse-history"), file = join(history, `${createHash("sha256").update(`${url.href} ${c.inputs.device}`).digest("hex").slice(0, 16)}.json`);
    const now = Object.fromEntries(Object.entries(r.categories).filter(([, x]) => x.score !== null).map(([id, x]) => [id, Math.round(x.score! * 100)]));
    const before = JSON.parse(await readFile(file, "utf8").catch(() => "null")) as Record<string, number> | null;
    await mkdir(history, { recursive: true }); await writeFile(file, JSON.stringify(now));
    const speed = now.performance ?? 0, files = await readSource(c.project);
    const refs = new Map(Object.values(r.categories).flatMap((k) => k.auditRefs.map((a) => [a.id, k.title] as const)));
    const weak = Object.entries(r.audits).filter(([id, a]) => refs.has(id) && !(id in VITALS) && a.score !== null && a.score < 0.9 && !["informative", "manual", "notApplicable"].includes(a.scoreDisplayMode));
    const link = (t: string) => t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
    return {
      outcome: speed < minimum ? "failed" : "passed", summary: `Speed ${speed} of 100${before?.performance !== undefined ? `, before ${before.performance}` : ""}. ${plural(weak.length, "point")} to improve`, files: ["lighthouse.json"],
      metrics: [...Object.entries(r.categories).filter(([, x]) => x.score !== null).map(([id, x]) => ({ name: x.title, value: now[id]!, unit: "/100", limit: id === "performance" ? minimum : null, ok: id === "performance" ? speed >= minimum : null })), ...Object.entries(VITALS).flatMap(([id, [name, limit]]) => { const v = r.audits[id]?.numericValue; return v === undefined ? [] : [{ name, value: Number(v.toFixed(v < 10 ? 3 : 0)), unit: id === "cumulative-layout-shift" ? "" : "ms", limit, ok: v <= limit }]; })],
      problems: weak.map(([id, a]) => { const nodes = (a.details?.items ?? []).map((i) => (i.node as { snippet?: string } | undefined)?.snippet ?? (typeof i.url === "string" ? i.url : "")).filter(Boolean); return problem({ area: "interface", severity: "warning", title: a.title, why: `${refs.get(id)} loses points here${a.displayValue ? `: ${a.displayValue}` : ""}.`, fix: link(a.description), place: nodes[0]?.startsWith("<") ? locateMarkup(files, nodes[0]) : null, evidence: nodes.slice(0, 5).map((n) => n.slice(0, 300)) }); }),
      ...(before && { tables: [table("Compared with the last run", ["Part", "Before", "Now"], Object.keys(now).map((k) => [r.categories[k]!.title, before[k], now[k]]))] }),
    };
  },
};

const pytest: Tool = {
  id: "pytest", number: 7, name: "Python tests (pytest)", group: "browser", kind: "inside", docs: "https://docs.pytest.org", what: "Runs Python tests with your project's own Python packages and shows the line that fails",
  needs: { type: "python", packages: { pytest: "9.2.0" } },
  fields: [field("path", "Folder or file", { default: ".", help: "Inside the project" }), field("filter", "Only tests whose name contains")],
  async run(c) {
    const path = await insideProject(c.project, c.inputs.path || ".", "Folder"), out = join(c.folder, "pytest.xml");
    const theirs = c.own_python ? c.python : projectPython(c.project), has = theirs && (await execute([theirs, "-c", "import pytest"], c.project, 30)).code === 0;
    c.say("Running the tests");
    const { output, code, late } = await execute([has ? theirs : c.python, "-m", "pytest", path, "--junitxml", out, "-q", ...(c.inputs.filter ? ["-k", c.inputs.filter] : [])], c.project, 420, { PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" });
    if (code === 5) throw new ToolError("There are no tests here. pytest looks for files named test_*.py");
    const cases = readJunit(await readFile(out, "utf8").catch(() => { throw new ToolError(late ? "The tests did not end within 7 minutes" : `pytest gave no result. ${output.trim().slice(-500)}`); }));
    const failed = cases.filter((t) => t.failure), files = await readSource(c.project);
    return { outcome: failed.length ? "failed" : "passed", summary: `${cases.length - failed.length - cases.filter((t) => t.skipped).length} of ${plural(cases.length, "test")} passed`, text: output.slice(-6000),
      tables: [table("Tests", ["Test", "Module", "Result", "Time (ms)"], cases.map((t) => [t.name, t.group, t.failure ? "failed" : t.skipped ? "skipped" : "passed", Math.round(t.seconds * 1000)]))],
      problems: failed.map((t) => {
        // The last line of the project's own code is where the value was wrong or the error began.
        const spot = [...t.failure!.matchAll(/^(\S+\.py):(\d+): /gm)].map((m) => ({ file: ownFile(c.project, c.project, m[1]!), line: Number(m[2]) })).findLast((s) => s.file && !/(^|\/)(\.?venv|env|site-packages)\//.test(s.file));
        return problem({ title: `Test fails: ${t.name}`, why: "The code no longer does what this test promises, or the test is out of date.", fix: /ModuleNotFoundError/.test(t.failure!) ? "Install the project's packages in a folder named .venv, together with pytest." : "Decide whether the code or the expectation is wrong, and correct that one.", place: spot ? placeAt(files, spot.file!, spot.line) : null, evidence: [t.failure!.split("\n").filter((l) => /^E\s|Error/.test(l)).slice(0, 3).join("\n").slice(0, 500) || t.failure!.slice(0, 300)] });
      }) };
  },
};

/** React tells this hook about each finished update, in development and in production builds. */
const HOOK = `(() => {
  const roots = new Set(), counts = new Map(); let id = 0, renderers = 0;
  const name = (f) => { const t = f.type; return typeof t === "function" ? t.displayName || t.name : t && typeof t === "object" ? t.displayName || t.render?.name || t.type?.name : null; };
  const changed = (f) => f.alternate && (f.memoizedState !== f.alternate.memoizedState || f.memoizedProps !== f.alternate.memoizedProps);
  const same = (a, b) => { const k = Object.keys(a ?? {}); return a !== b && k.length === Object.keys(b ?? {}).length && k.every((x) => Object.is(a[x], b[x])); };
  const visit = (f, use) => { for (; f; f = f.sibling) { use(f); visit(f.child, use); } };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false, checkDCE() {}, inject(r) { renderers++; this.renderers.set(++id, r); return id; }, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, on() {}, off() {}, sub() { return () => {}; }, emit() {},
    onCommitFiberRoot(_, root) { roots.add(root); visit(root.current, (f) => { const n = name(f); if (!n) return; const c = counts.get(n) ?? { renders: 0, wasted: 0 }; const first = !f.alternate; if (first && !f.__mtool) { f.__mtool = true; c.renders++; } else if (!first && changed(f) && f.actualDuration !== 0 && f.alternate.child !== f.child) { c.renders++; if (same(f.memoizedProps, f.alternate.memoizedProps) && f.memoizedState === f.alternate.memoizedState) c.wasted++; } counts.set(n, c); }); } };
  const show = (v, d = 0) => v === null || typeof v !== "object" ? (typeof v === "function" ? "(function)" : v === undefined ? "undefined" : typeof v === "string" ? v.slice(0, 80) : v) : v.$$typeof ? "(element)" : v instanceof Node ? "(element)" : d > 1 ? "…" : Array.isArray(v) ? v.slice(0, 5).map((x) => show(x, d + 1)) : Object.fromEntries(Object.entries(v).slice(0, 12).map(([k, x]) => [k, show(x, d + 1)]));
  window.__mtoolReact = () => { const out = []; const walk = (f, depth) => { for (; f; f = f.sibling) { const n = name(f); if (n && out.length < 400) { const state = []; for (let s = f.tag === 1 ? null : f.memoizedState; s && typeof s === "object" && "next" in s && state.length < 8; s = s.next) if (s.queue) state.push(show(s.memoizedState)); if (f.tag === 1 && f.memoizedState) state.push(show(f.memoizedState)); const { children, ...props } = f.memoizedProps ?? {}; out.push({ depth, name: n, props: show(props), state, ...counts.get(n) }); } walk(f.child, depth + (n ? 1 : 0)); } }; for (const r of roots) walk(r.current.child, 0); return { react: renderers > 0, list: out }; };
})()`;
const react: Tool = {
  id: "react", number: 21, name: "Look inside a React page", group: "logs", kind: "inside", docs: "https://react.dev/learn/react-developer-tools", what: "Shows the components of a page with their values, and those that draw again without a reason",
  fields: [PAGE, field("steps", "First do this", { type: "textarea", help: "One step per line: fill Name = value, click Button, expect Text" })],
  async run(c) {
    const url = address(c.inputs.url), steps = c.inputs.steps?.trim() ? readSteps(c.inputs.steps) : [], browser = await openBrowser();
    try {
      const page = await browser.newPage();
      await page.addInitScript(HOOK);
      await page.goto(url.href, { waitUntil: "load", timeout: 30_000 });
      page.setDefaultTimeout(8000);
      for (const s of steps) {
        c.say(`${s.action.replace("_", " ")} ${s.target}`);
        await (s.action === "goto" ? page.goto(new URL(s.target, url).href) : s.action === "fill" ? page.getByLabel(s.target).or(page.getByPlaceholder(s.target)).first().fill(s.value!) : s.action === "click" ? page.getByRole("button", { name: s.target }).or(page.getByRole("link", { name: s.target })).first().click() : page.getByText(s.target).first().waitFor()).catch(() => { throw new ToolError(`The step "${s.target}" could not be done`); });
      }
      await page.waitForTimeout(500);
      const { react: found, list } = (await page.evaluate("window.__mtoolReact()")) as { react: boolean; list: { depth: number; name: string; props: unknown; state: unknown[]; renders?: number; wasted?: number }[] };
      if (!found) throw new ToolError("This page does not use React");
      const files = await readSource(c.project), wasteful = [...new Map(list.filter((x) => (x.wasted ?? 0) >= 3).map((x) => [x.name, x])).values()];
      return { outcome: wasteful.length ? "failed" : "info", summary: `${plural(list.length, "component")}, ${wasteful.length} draw again without a reason`, tables: [table("Components", ["Component", "Values", "State", "Drawn"], list.map((x) => [`${"  ".repeat(Math.min(x.depth, 12))}${x.name}`, x.props, x.state.length ? x.state : null, x.renders]))],
        problems: wasteful.map((x) => { const at = files.filter((f) => /\.(jsx?|tsx?|mjs)$/.test(f.file)).sort((a, b) => Number(/\.[jt]sx$/.test(b.file)) - Number(/\.[jt]sx$/.test(a.file))).flatMap((f) => f.lines.flatMap((l, i) => (new RegExp(`(function|const|class)\\s+${x.name.replace(/\W/g, "")}\\b`).test(l) ? [placeAt(files, f.file, i + 1)] : [])))[0] ?? null; return problem({ area: "interface", severity: "warning", title: `${x.name} was drawn ${x.wasted} times with the same values`, why: "The browser does work that changes nothing. Large pages feel slow.", fix: `Wrap it in memo(), or move the state that changes closer to where it is used.`, place: at }); }) };
    } finally { await browser.close(); }
  },
};

export const browserTools: Tool[] = [playwright, record, vitest, testingLibrary, storybook, axe, lighthouse, pytest, react];
