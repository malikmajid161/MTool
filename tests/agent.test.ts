import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Examination } from "../contracts/examination.ts";
import { joinCauses } from "../src/agent/causes.ts";
import { examine, newExamination, reachedByTests } from "../src/agent/examine.ts";
import { workingCopy } from "../src/agent/run-parts.ts";
import { understand } from "../src/agent/understand.ts";
import { delivery } from "../src/health/signals.ts";
import { readSource } from "../src/health/source.ts";
import type { Found } from "../src/health/tools.ts";
import { startServer } from "../src/server.ts";

// Make Python discovery deterministic on every host: a fixture with no venv of its own never borrows the
// machine's global Python, so the missing-requirements and torch-guard branches are actually exercised.
process.env.MTOOL_IGNORE_SYSTEM_PYTHON = "1";
let root: string, shop: string, memory: string, out: string;
const put = async (path: string, text: string) => { await mkdir(join(shop, path, ".."), { recursive: true }); await writeFile(join(shop, path), text); };
const TEST = `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { sum } from "../src/sum.js";\ntest("adds", () => { assert.equal(sum(1, 1), 2); });\n`;
before(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "mtool-agent-test-"))); shop = join(root, "shop"); memory = join(root, "memory.json"); out = join(root, "out");
  await put("package.json", JSON.stringify({ name: "shop", type: "module", workspaces: ["packages/*"], scripts: { test: "node --test --test-reporter=tap tests/*.test.js" } })); await put("package-lock.json", '{"lockfileVersion":3,"packages":{}}');
  await put("packages/a/package.json", JSON.stringify({ name: "a", dependencies: { b: "1" } }));
  await put("src/sum.js", "export function sum(a, b) {\n  return a - b;\n}\n"); await put("tests/sum.test.js", TEST);
  await put(".env", "SECRET_KEY=real-secret-value\n"); await put("data/shop.db", "x"); await put("server-dist/packed.js", "eval(1)"); await put("api/requirements.txt", "fastapi\ntorch\n"); await put("api/app/main.py", 'import os\nfrom fastapi import FastAPI\napp = FastAPI()\nkey = os.getenv("GROQ_KEY")\n');
});
after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const look = (runs = true, o = {}) => examine(newExamination(shop, runs), out, () => {}, { memory, ...o });
const step = (e: Examination, id: string) => e.steps.find((s) => s.id === id)!;

test("the parts of a project are recognised without running it", async () => {
  const u = await understand(shop);
  assert.deepEqual(u.parts.map((p) => [p.folder, p.kind]), [[".", "package"], ["packages/a", "package"], ["api", "service"]]);
  assert.equal(u.services[0]!.app, "app.main:app"); assert.deepEqual(u.services[0]!.variables, ["GROQ_KEY"]);
  assert.ok(!(await readSource(shop)).some((f) => f.file.startsWith("server-dist")), "packed copies are not source code");
});
test("everything runs in a copy without secrets, databases and packed programs", async () => {
  const c = await workingCopy(shop);
  try { for (const gone of [".env", "data/shop.db", "server-dist"]) assert.ok(!existsSync(join(c.root, gone)), gone); assert.ok(existsSync(join(c.root, "src/sum.js"))); } finally { await c.remove(); }
  assert.ok(!existsSync(c.root));
});
test("the agent finds, remembers, sees the repair, and notices when a bug returns", { timeout: 120_000 }, async () => {
  const before = await readFile(join(shop, "src/sum.js"), "utf8"), bug = (e: Examination) => e.problems.find((p) => p.title === "Test fails: adds");
  const first = await look(); assert.equal(first.status, "finished", first.error ?? ""); assert.equal(first.verdict, "broken");
  assert.equal(bug(first)!.state, "new"); assert.equal(bug(first)!.proof, "ran"); assert.equal(first.problems[0], bug(first), "what was seen failing comes first");
  // Honest on any host: either the torch guard blocks (no project python with the deps), or the service
  // started and a step that tested zero operations must NOT read as a clean pass (R006-4).
  const api = step(first, "api:api");
  if (api.status === "blocked") assert.match(api.message, /torch is too large/);
  else assert.notEqual(api.status, "good", `a started service that tested nothing must not be reported good: ${api.status} / ${api.message}`);
  const second = await look(); assert.equal(step(second, "tests").status, "reused"); assert.equal(bug(second)!.state, "known"); assert.equal(second.fixed.length, 0);
  await put("src/sum.js", before.replace("a - b", "a + b"));
  const third = await look(); assert.equal(step(third, "tests").status, "done", "a changed file runs the step again"); assert.equal(bug(third), undefined); assert.deepEqual(third.fixed.map((f) => f.title), ["Test fails: adds"]);
  await put("src/sum.js", `// a new line above\n${before}`);
  const fourth = await look(); assert.equal(bug(fourth)!.state, "returned"); assert.match(fourth.summary, /1 came back/);
});
test("a step that did not run never calls a problem fixed", async () => {
  await put("src/sum.js", "export const sum = (a, b) => a * 0;\n");
  const read = await look(false); assert.equal(step(read, "tests").status, "skipped"); assert.equal(read.fixed.length, 0); assert.ok(read.limits.some((l) => /not run/.test(l)));
});
test("many failures with one cause become one finding", async () => {
  const files = await readSource(shop), item = (title: string, text: string) => ({ step: "tests", problem: { area: "tests", severity: "problem", title, why: "", fix: "", place: null, evidence: [text], more_places: [] } as Found });
  await put("src/page.js", 'import data from "../content/a/one.json";\nexport default data;\n');
  const all = joinCauses([1, 2, 3, 4].map((n) => item(`Test fails: t${n}`, `Failed to resolve import "../content/a/one.json" from "src/page.js". Does the file exist?`)).concat(item("Test fails: other", "expected 1 to be 2")), shop, await readSource(shop), []);
  assert.equal(all.length, 2); const cause = all.find((x) => /content is missing/.test(x.problem.title))!.problem;
  assert.match(cause.title, /4 checks cannot start/); assert.deepEqual([cause.place!.file, cause.place!.line], ["src/page.js", 1]);
  assert.match(joinCauses([item("Test fails: x", "ModuleNotFoundError: No module named 'fastapi.x'")], shop, files, [])[0]!.problem.title, /package fastapi is not installed/);
});
test("a file counts as tested when a test reaches it through other files", () => {
  const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
  assert.deepEqual([...reachedByTests([f("tests/a.test.ts", 'import x from "../src/a.js"'), f("src/a.ts", 'export * from "./b"'), f("src/b/index.ts", ""), f("src/c.ts", "")])].sort(), ["src/a.ts", "src/b/index.ts", "tests/a.test.ts"]);
});
test("a pnpm workspace covers its packages", async () => {
  const base = await mkdtemp(join(tmpdir(), "mtool-pnpm-")); await mkdir(join(base, "packages/a"), { recursive: true });
  const pkg = JSON.stringify({ name: "x", dependencies: { left: "1.0.0" } });
  await writeFile(join(base, "package.json"), pkg); await writeFile(join(base, "packages/a/package.json"), pkg); await writeFile(join(base, "pnpm-lock.yaml"), ""); await writeFile(join(base, "pnpm-workspace.yaml"), "packages:\n  # apps\n  - 'packages/*'\ncatalog:\n  a: 1\n");
  const part = (folder: string, name: string) => ({ folder, name, pkg: JSON.parse(pkg) }) as Parameters<typeof delivery>[1][number];
  try { assert.ok(!(await delivery(base, [part(base, ""), part(join(base, "packages/a"), "packages/a")], [])).problems.some((p) => /lock file/.test(p.title))); }
  finally { await rm(base, { recursive: true, force: true }); }
});

test("a package of a workspace needs no lock file of its own", async () => {
  const u = await understand(shop), r = await delivery(shop, u.packages, await readSource(shop));
  assert.ok(!r.problems.some((p) => /packages\/a\/package\.json has no lock file/.test(p.title)));
});
test("the API examines any folder, shows its progress and can stop", { timeout: 60_000 }, async () => {
  const s = await startServer(0, { output: join(root, "server"), memory: join(root, "m2.json") }), post = (path: string, body: object) => fetch(`${s.url}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.equal((await post("examinations", { folder: "relative" })).status, 400);
    const start = await post("examinations", { folder: shop }); assert.equal(start.status, 202); const { examination_id: id } = (await start.json()) as { examination_id: string };
    assert.match(await (await fetch(`${s.url}/api/examinations/${id}/events`)).text(), /"type":"done"/);
    const e = (await (await fetch(`${s.url}/api/examinations/${id}`)).json()) as Examination; assert.equal(e.status, "finished"); assert.ok(e.steps.length > 4);
    assert.equal(((await (await fetch(`${s.url}/api/examinations`)).json()) as unknown[]).length, 1); assert.equal((await post(`examinations/${id}/stop`, {})).status, 409); assert.equal((await fetch(`${s.url}/api/examinations/none`)).status, 404);
  } finally { await s.close(); }
});

test("a Flask project without requirements.txt is recognised, and every omission is explained", { timeout: 60_000 }, async () => {
  const w = join(root, "water"); await mkdir(join(w, "web"), { recursive: true });
  await writeFile(join(w, "app.py"), 'import os\nfrom flask import Flask, jsonify\nimport pymysql\nfrom waitress import serve\nfrom rules import x\n\napp = Flask(__name__)\n'); await writeFile(join(w, "rules.py"), "x = 1\n"); await writeFile(join(w, "web", "index.html"), "<!doctype html><title>Water</title><button></button>");
  const read = await examine(newExamination(w, false), out, () => {}, { memory: join(root, "m3.json") });
  assert.deepEqual(read.parts.map((p) => [p.folder, p.kind, p.what, p.missing]), [[".", "service", "Flask service, MySQL", ["requirements.txt"]], ["web", "page", "plain HTML pages", []]]);
  assert.match(read.problems[0]!.fix, /flask, pymysql, waitress$/); assert.equal(step(read, "site:web").reason, "needs_permission"); assert.match(read.summary, /did not run/); assert.notEqual(read.verdict, "healthy");
  const ran = await examine(newExamination(w, true), out, () => {}, { memory: join(root, "m3.json") });
  assert.equal(step(ran, "start:.").reason, "missing_packages"); assert.match(step(ran, "start:.").message, /has no requirements\.txt/); assert.match(step(ran, "start:.").message, /flask, pymysql, waitress/); assert.equal(step(ran, "site:web").status, "done"); assert.ok(ran.problems.some((p) => p.area === "interface" && p.place?.file === "web/index.html"));
  // R008-1: when the project ships its own installer, the message names it instead of implying nothing can be done.
  await writeFile(join(w, "run_windows.bat"), "python -m venv .venv\n.venv\\Scripts\\pip install flask pymysql waitress\n");
  const ran2 = await examine(newExamination(w, true), out, () => {}, { memory: join(root, "m3b.json") });
  assert.match(step(ran2, "start:.").message, /run_windows\.bat/, "the message points to the project's own installer");
});

test("a proven fix is applied safely to the folder and retested, and undo restores it", { timeout: 90_000 }, async () => {
  const shop2 = join(root, "fixme"); await mkdir(join(shop2, "src"), { recursive: true }); await mkdir(join(shop2, "tests"), { recursive: true });
  await writeFile(join(shop2, "package.json"), JSON.stringify({ name: "fixme", type: "module", scripts: { test: "node --test --test-reporter=tap tests/*.test.js" } }));
  await writeFile(join(shop2, "package-lock.json"), '{"lockfileVersion":3,"packages":{}}');
  await writeFile(join(shop2, "src", "sum.js"), "export const sum = (a, b) => a - b;\n");
  await writeFile(join(shop2, "tests", "sum.test.js"), 'import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { sum } from "../src/sum.js";\ntest("adds", () => assert.equal(sum(1, 1), 2));\n');
  const mem = join(root, "mfix.json");
  const e = await examine(newExamination(shop2, true), out, () => {}, { memory: mem });
  const bug = e.problems.find((p) => p.title === "Test fails: adds")!; assert.ok(bug, "the bug is found");
  const { verifyFix, applyFix } = await import("../src/agent/fix.ts");
  // A change that does not fix it is refused.
  const bad = await verifyFix(e, { step_id: "tests", problem_id: bug.id, file: "src/sum.js", before: "a - b", after: "a - b + 0" }, out);
  assert.equal(bad.verified, false);
  // The real fix verifies, applies and sticks.
  const plan = await verifyFix(e, { step_id: "tests", problem_id: bug.id, file: "src/sum.js", before: "a - b", after: "a + b" }, out);
  assert.equal(plan.verified, true, plan.message); assert.equal(plan.caused.length, 0);
  assert.equal((await readFile(join(shop2, "src", "sum.js"), "utf8")).includes("a - b"), true, "verify does not touch the folder");
  await assert.rejects(applyFix(e, plan.fix_id, "wrong", out), /match|approv/i, "a wrong approval is refused");
  const applied = await applyFix(e, plan.fix_id, plan.plan_id, out);
  assert.equal(applied.status, "applied", applied.message);
  assert.equal((await readFile(join(shop2, "src", "sum.js"), "utf8")).trim(), "export const sum = (a, b) => a + b;");
  const { undoFix } = await import("../src/agent/fix.ts");
  const undone = await undoFix(e, plan.fix_id, out); assert.equal(undone.status, "undone");
  assert.equal((await readFile(join(shop2, "src", "sum.js"), "utf8")).includes("a - b"), true, "undo restores the original");
});

test("a Node web service is recognised and set up to be probed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-node-"));
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "api", type: "module", scripts: { start: "node server.js" }, dependencies: { express: "^5.0.0", "better-sqlite3": "*" } }));
  await writeFile(join(dir, "server.js"), 'import express from "express";\nconst app = express();\napp.get("/items", (req, res) => res.json({ q: req.query.name }));\napp.listen(process.env.PORT || 3000);\n');
  const u = await understand(dir);
  assert.equal(u.nodeServices.length, 1, "one Node service");
  assert.deepEqual(u.nodeServices[0]!.start, ["npm", "start"]);
  assert.equal(u.nodeServices[0]!.database, "SQLite");
  assert.ok(u.parts.some((p) => p.kind === "service" && p.what.includes("Node service")), "listed as a service part");
  await rm(dir, { recursive: true, force: true });
});

test("a Vite page is not mistaken for a Node service", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mtool-vite-"));
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "web", type: "module", scripts: { start: "vite" }, dependencies: { express: "^5.0.0", vite: "^5.0.0" } }));
  const u = await understand(dir);
  assert.equal(u.nodeServices.length, 0, "vite dep means a page, not a probeable server");
  await rm(dir, { recursive: true, force: true });
});

test("the companion reads any language, maps the layout, and finds duplicates and clutter", async () => {
  const { survey } = await import("../src/agent/survey.ts");
  const dir = await mkdtemp(join(tmpdir(), "mtool-survey-"));
  const w = async (p: string, t: string) => { await mkdir(join(dir, p, ".."), { recursive: true }); await writeFile(join(dir, p), t); };
  await w("src/main.go", "package main\nimport \"fmt\"\nfunc main() { fmt.Println(helper()) }\n");       // Go, references helper
  await w("src/helper.go", "package main\nfunc helper() string { return \"hi\" }\n");                    // referenced
  await w("src/orphan.go", "package main\nfunc orphan() string { return \"x\" }\n");                     // referenced by nobody
  await w("api/app.py", "from fastapi import FastAPI\napp = FastAPI()\n");                               // Python + FastAPI
  await w("web/index.html", "<!doctype html><h1>hi</h1>");                                               // HTML
  await w("copy-a.txt", "the exact same bytes here\n");
  await w("nested/copy-b.txt", "the exact same bytes here\n");                                           // duplicate of copy-a
  await w("build/out.js", "console.log(1)");                                                             // clutter (build output)
  await w(".DS_Store", "junk");                                                                          // clutter (OS leftover)
  await w("package.json", JSON.stringify({ dependencies: { express: "^5.0.0", pg: "^8.0.0" } }));        // Express + PostgreSQL
  spawnSync("git", ["-C", dir, "init", "-q"]);
  spawnSync("git", ["-C", dir, "add", "-A"]);
  spawnSync("git", ["-C", dir, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "x"]);
  const s = await survey(dir);
  const langs = s.languages.map((l) => l.name);
  assert.ok(langs.includes("Go") && langs.includes("Python") && langs.includes("HTML"), `languages: ${langs.join(",")}`);
  const fw = s.frameworks.map((f) => f.name);
  assert.ok(fw.includes("FastAPI") && fw.includes("Express") && fw.includes("PostgreSQL"), `frameworks: ${fw.join(",")}`);
  assert.equal(s.duplicates.length, 1, "one duplicate group");
  assert.equal(s.duplicates[0]!.files.length, 2);
  assert.ok(s.extra.some((e) => e.file === ".DS_Store"), `OS leftover flagged: ${s.extra.map((e) => e.file).join(",")}`);
  assert.ok(s.extra.some((e) => e.file.startsWith("build/") && /committed to git/.test(e.why)), `committed build output flagged: ${s.extra.map((e) => e.file).join(",")}`);
  assert.ok(s.unreferenced.some((u) => u.file === "src/orphan.go"), `unreferenced: ${s.unreferenced.map((u) => u.file).join(",")}`);
  assert.ok(!s.unreferenced.some((u) => u.file === "src/helper.go"), "a referenced file is not called unused");
  assert.ok(s.structure.some((x) => x.path === "src" && x.role === "source code"), "layout roles");
  await rm(dir, { recursive: true, force: true });
});

test("the project's own tests in any language: run when the toolchain is present, honestly blocked when not", async () => {
  // A Go project: Mtool should plan a 'go test' check and, with no Go installed here, block it honestly (never guess a pass).
  const go = await mkdtemp(join(tmpdir(), "mtool-go-"));
  await writeFile(join(go, "go.mod"), "module x\ngo 1.22\n");
  await writeFile(join(go, "main.go"), "package main\nfunc main() {}\n");
  await writeFile(join(go, "main_test.go"), "package main\nimport \"testing\"\nfunc TestX(t *testing.T) { if 1+1 != 2 { t.Fatal(\"no\") } }\n");
  const e = await examine(newExamination(go, true), join(go, "out"), () => {}, { memory: join(go, "m.json") });
  const goStep = e.steps.find((s) => s.id === "check:go-test");
  assert.ok(goStep, "a go test step was planned");
  assert.ok(goStep!.status === "blocked" || goStep!.status === "done", `go step status: ${goStep!.status}`);
  if (goStep!.status === "blocked") assert.equal(goStep!.reason, "missing_packages", "blocked because Go is not installed, stated honestly");
  assert.ok(!e.problems.some((p) => /Go tests/.test(p.title) && p.proof === "ran") || goStep!.status === "done", "no runtime Go verdict unless it actually ran");
  await rm(go, { recursive: true, force: true });
});

test("a failing project check is caught at runtime and proven; a passing one is not a problem", async () => {
  const { findProgram } = await import("../src/toolbox/install.ts");
  const hasMake = !!findProgram(["make"]);
  const bad = await mkdtemp(join(tmpdir(), "mtool-make-bad-"));
  await writeFile(join(bad, "main.c"), "int main(){return 0;}\n");
  await writeFile(join(bad, "Makefile"), "test:\n\texit 1\n");
  const e1 = await examine(newExamination(bad, true), join(bad, "out"), () => {}, { memory: join(bad, "m.json") });
  const s1 = e1.steps.find((s) => s.id === "check:make-test");
  assert.ok(s1, "a make check step was planned");
  if (hasMake) {
    // Make is installed here, so this exercises the real run path.
    assert.equal(s1!.status, "done", `make step ran: ${s1!.status}`);
    assert.ok(e1.problems.some((p) => /Make tests fail/.test(p.title) && p.proof === "ran"), "a failing check is a proven runtime problem");
  } else {
    // No make (e.g. Windows CI): the step must block honestly, never a guessed pass.
    assert.equal(s1!.status, "blocked", `make step blocked without make: ${s1!.status}`);
    assert.equal(s1!.reason, "missing_packages", "blocked because make is not installed");
    assert.ok(!e1.problems.some((p) => /Make tests fail/.test(p.title)), "no runtime verdict when make is absent");
  }
  await rm(bad, { recursive: true, force: true });

  if (hasMake) {
    const good = await mkdtemp(join(tmpdir(), "mtool-make-good-"));
    await writeFile(join(good, "main.c"), "int main(){return 0;}\n");
    await writeFile(join(good, "Makefile"), "test:\n\ttrue\n");
    const e2 = await examine(newExamination(good, true), join(good, "out"), () => {}, { memory: join(good, "m.json") });
    assert.ok(!e2.problems.some((p) => /Make tests fail/.test(p.title)), "a passing check reports no failure");
    await rm(good, { recursive: true, force: true });
  }
});

test("the companion names real frameworks and libraries from each language's manifest", async () => {
  const { survey } = await import("../src/agent/survey.ts");
  const dir = await mkdtemp(join(tmpdir(), "mtool-dep-"));
  const w = async (p: string, t: string) => { await mkdir(join(dir, p, ".."), { recursive: true }); await writeFile(join(dir, p), t); };
  await w("go.mod", "module x\ngo 1.22\nrequire github.com/gin-gonic/gin v1.9.1\n");
  await w("svc/Cargo.toml", "[dependencies]\naxum = \"0.7\"\nsqlx = \"0.7\"\n");
  await w("php/composer.json", JSON.stringify({ require: { "laravel/framework": "^11" } }));
  await w("rb/Gemfile", "gem 'rails'\n");
  await w("net/app.csproj", "<Project><ItemGroup><PackageReference Include=\"Microsoft.AspNetCore.App\"/></ItemGroup></Project>");
  await w("jv/pom.xml", "<project><dependencies><dependency><groupId>org.springframework.boot</groupId></dependency></dependencies></project>");
  const names = (await survey(dir)).frameworks.map((f) => f.name);
  for (const want of ["Gin", "Axum", "SQLx", "Laravel", "Ruby on Rails", "ASP.NET Core", "Spring Boot"]) assert.ok(names.includes(want), `expected ${want} in ${names.join(",")}`);
  await rm(dir, { recursive: true, force: true });
});

test("a folder of several projects suppresses misleading root-level README/changelog/CI findings and names the projects", async () => {
  const col = await mkdtemp(join(tmpdir(), "mtool-coll-"));
  const w = async (p: string, t: string) => { await mkdir(join(col, p, ".."), { recursive: true }); await writeFile(join(col, p), t); };
  // Two independent projects under one folder; the folder itself has no manifest.
  await w("alpha/package.json", JSON.stringify({ name: "alpha", type: "module" }));
  await w("alpha/index.js", "console.log(1)\n");
  await w("beta/go.mod", "module beta\ngo 1.22\n");
  await w("beta/main.go", "package main\nfunc main(){}\n");
  const e = await examine(newExamination(col, false), join(col, "out"), () => {}, { memory: join(col, "m.json") });
  assert.ok(!e.problems.some((p) => /no README|no list of changes|No tests run when code is pushed/.test(p.title)), `root delivery findings suppressed: ${e.problems.map((p) => p.title).join("|")}`);
  assert.ok(e.limits.some((l) => /holds 2 separate projects/.test(l) && /alpha/.test(l) && /beta/.test(l)), `names the projects: ${e.limits.join(" / ")}`);
  await rm(col, { recursive: true, force: true });
});

test("a large project is surveyed without freezing the event loop (R012-1)", { timeout: 60_000 }, async () => {
  const { survey } = await import("../src/agent/survey.ts");
  const dir = await mkdtemp(join(tmpdir(), "mtool-big-"));
  for (let g = 0; g < 60; g++) { const sub = join(dir, "app", `m${g}`); await mkdir(sub, { recursive: true }); const w = []; for (let i = 0; i < 100; i++) w.push(writeFile(join(sub, `f${i}.ts`), `export const v${g}_${i} = ${i};\nimport { helper } from "./f${(i + 1) % 100}";\n`)); await Promise.all(w); }
  let maxLag = 0, last = Date.now();
  const timer = setInterval(() => { const now = Date.now(); maxLag = Math.max(maxLag, now - last - 20); last = now; }, 20);
  const s = await survey(dir);
  clearInterval(timer);
  assert.ok(s.totals.files >= 6000, `surveyed the files: ${s.totals.files}`);
  assert.equal(s.truncated, false, "under the scan cap");
  assert.ok(maxLag < 1500, `event loop stayed responsive during the survey (max lag ${maxLag}ms)`);
  await rm(dir, { recursive: true, force: true });
});

test("on a git repo the survey counts tracked source, not generated files (R013-1)", { timeout: 60_000 }, async () => {
  const { survey } = await import("../src/agent/survey.ts");
  const { spawnSync } = await import("node:child_process");
  const dir = await mkdtemp(join(tmpdir(), "mtool-tracked-"));
  const g = (...a: string[]) => spawnSync("git", ["-C", dir, ...a]);
  g("init", "-q");
  await mkdir(join(dir, "packages", "api"), { recursive: true });
  await writeFile(join(dir, "packages", "api", "main.ts"), "export const x = 1;\n");
  await writeFile(join(dir, "README.md"), "# tracked\n");
  g("add", "-A"); g("-c", "user.email=a@b", "-c", "user.name=Dev", "commit", "-qm", "init");
  // a large untracked generated tree that must NOT drown out the tracked source
  await mkdir(join(dir, "generated"), { recursive: true });
  for (let i = 0; i < 500; i++) await writeFile(join(dir, "generated", `g${i}.js`), "x".repeat(50));
  const s = await survey(dir);
  assert.ok(s.totals.files < 50, `counts tracked source only, not the 500 generated files: ${s.totals.files}`);
  assert.ok(s.structure.some((x) => x.path === "packages"), `the packages folder appears: ${s.structure.map((x) => x.path).join(",")}`);
  assert.ok(!s.structure.some((x) => x.path === "generated"), "untracked generated tree is not surveyed");
  await rm(dir, { recursive: true, force: true });
});

test("the apply route can put the fix in a new copy of the folder, leaving the original untouched", async () => {
  const { mkdtemp, mkdir, writeFile, readFile, rm } = await import("node:fs/promises"); const { existsSync } = await import("node:fs");
  const { tmpdir } = await import("node:os"); const { basename, join } = await import("node:path");
  const { applyRepair } = await import("../src/agent/fix.ts"); const { deterministicRepairs } = await import("../src/agent/repair.ts");
  const parent = await mkdtemp(join(tmpdir(), "mtool-copy-")), root = join(parent, "app");
  const output = join(parent, "out"); await mkdir(root, { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "app", version: "0.0.1", scripts: {} }));
  const e = newExamination(root, false);
  e.steps = [{ id: "delivery", name: "Delivery and documents", why: "", tools: [], runs: false, status: "ran" } as never];
  e.problems = [{ id: "d1", step: "delivery", area: "delivery", severity: "warning", title: "The project has no README", why: "", fix: "", evidence: [], state: "new", proof: "static" } as never];
  await deterministicRepairs(e, output);
  assert.ok(e.problems[0]!.repair?.plan_id, "the deterministic repair prepared a plan");
  const result = await applyRepair(e, "d1", e.problems[0]!.repair!.plan_id, output, true);
  assert.equal(result.status, "applied");
  assert.ok(e.problems[0]!.repair!.diff.includes("# app"), "the diff ships the full new file content for UI preview");
  assert.ok(result.folder && basename(result.folder) === "app-mtool-fixes", "the new sibling folder was created");
  assert.ok(!existsSync(join(root, "README.md")), "the original folder was NOT touched");
  assert.ok(existsSync(join(result.folder!, "README.md")), "the README was written in the new copy");
  // Collision: a second apply picks the next free name.
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "app", version: "0.0.1", scripts: {} })); // reset marker
  const again = await applyRepair(e, "d1", e.problems[0]!.repair!.plan_id, output, true);
  assert.equal(again.status, "applied"); assert.equal(basename(again.folder!), "app-mtool-fixes-1");
  await rm(parent, { recursive: true, force: true });
});

test("undoRepair removes a sibling copy; and restores the original file when applied in place", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises"); const { existsSync } = await import("node:fs");
  const { tmpdir } = await import("node:os"); const { join, basename } = await import("node:path");
  const { applyRepair, undoRepair } = await import("../src/agent/fix.ts"); const { deterministicRepairs } = await import("../src/agent/repair.ts");
  const parent = await mkdtemp(join(tmpdir(), "mtool-undo-")), root = join(parent, "app"); const output = join(parent, "out"); await mkdir(root, { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "app", version: "0.0.1", scripts: {} }));
  const e = newExamination(root, false);
  e.steps = [{ id: "delivery", name: "Delivery", why: "", tools: [], runs: false, status: "ran" } as never];
  e.problems = [{ id: "d1", step: "delivery", area: "delivery", severity: "warning", title: "The project has no README", why: "", fix: "", evidence: [], state: "new", proof: "static" } as never];
  await deterministicRepairs(e, output);
  // 1) New-folder apply + undo removes the copy and leaves original alone.
  const r1 = await applyRepair(e, "d1", e.problems[0]!.repair!.plan_id, output, true);
  assert.ok(r1.folder && existsSync(join(r1.folder, "README.md")));
  const u1 = await undoRepair(e, "d1", output, r1.folder);
  assert.equal(u1.status, "undone"); assert.ok(!existsSync(r1.folder!), "the copy was removed");
  assert.ok(!existsSync(join(root, "README.md")), "the original still has no README");
  // 2) New-folder undo rejects an unrelated folder.
  await assert.rejects(() => undoRepair(e, "d1", output, join(parent, "somewhere-else")), /Only Mtool-fixes copies/);
  // 3) In-place create + undo removes the created file.
  const r2 = await applyRepair(e, "d1", e.problems[0]!.repair!.plan_id, output, false);
  assert.equal(r2.status, "applied"); assert.ok(existsSync(join(root, "README.md")));
  const u2 = await undoRepair(e, "d1", output);
  assert.equal(u2.status, "undone"); assert.ok(!existsSync(join(root, "README.md")));
  void basename;
  await rm(parent, { recursive: true, force: true });
});
