import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { examine, newExamination } from "../src/agent/examine.ts";
import { readRoutes } from "../src/agent/probe.ts";
import type { SourceFile } from "../src/health/source.ts";

const file = (f: string, text: string): SourceFile => ({ file: f, text, lines: text.split("\n") });

test("routes with their input names are read from the code", () => {
  const flask = readRoutes([file("app.py", [
    "@app.get('/users/<id>')",
    "def u(id):",
    "    q = request.args.get('name')",
    "    return q",
    "@app.route('/pay', methods=['POST'])",
    "def pay():",
    "    return request.json['amount']",
  ].join("\n"))]);
  assert.deepEqual(flask.find((r) => r.path === "/users/<id>")?.query, ["name"]);
  assert.deepEqual(flask.find((r) => r.path === "/pay")?.method, "POST");
  const express = readRoutes([file("routes.js", "app.get('/items', (req, res) => { const { sort } = req.query; res.send(sort); });")]);
  assert.deepEqual(express[0], { method: "GET", path: "/items", file: "routes.js", line: 1, query: ["sort"], body: [], html: true });
});

let root: string;
before(async () => { root = await mkdtemp(join(tmpdir(), "mtool-prover-")); });
after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

test("the prover proves SQL injection, XSS and path traversal on a running copy, each with a repro", { timeout: 120_000 }, async () => {
  const v = join(root, "vuln");
  await mkdir(join(v, "static"), { recursive: true });
  await writeFile(join(v, "requirements.txt"), "fastapi\nuvicorn\n");
  await writeFile(join(v, "static", "notes.txt"), "ok");
  await writeFile(join(v, "main.py"), [
    "import os, sqlite3",
    "from fastapi import FastAPI",
    "from fastapi.responses import HTMLResponse, PlainTextResponse",
    "app = FastAPI()",
    "db = sqlite3.connect(':memory:', check_same_thread=False)",
    "db.execute('CREATE TABLE u (id INTEGER, name TEXT)')",
    "db.execute(\"INSERT INTO u VALUES (1, 'Ali')\")",
    "@app.get('/users')",
    "def users(name: str = ''):",
    "    return {'rows': db.execute(\"SELECT id FROM u WHERE name = '\" + name + \"'\").fetchall()}",
    "@app.get('/hello', response_class=HTMLResponse)",
    "def hello(who: str = 'x'):",
    "    return '<h1>' + who + '</h1>'",
    "@app.get('/file', response_class=PlainTextResponse)",
    "def rf(name: str = 'notes.txt'):",
    "    return open(os.path.join('static', name)).read()",
  ].join("\n"));
  const venv = spawnSync(process.platform === "win32" ? "python" : "python3", ["-m", "venv", ".venv"], { cwd: v });
  assert.equal(venv.status, 0, venv.stderr?.toString());
  const pip = spawnSync(join(v, ".venv", process.platform === "win32" ? "Scripts" : "bin", "python"), ["-m", "pip", "install", "-q", "fastapi", "uvicorn"], { cwd: v });
  assert.equal(pip.status, 0, pip.stderr?.toString());
  const e = await examine(newExamination(v, true), join(root, "out"), () => {}, { memory: join(root, "mv.json") });
  const titles = e.problems.map((p) => p.title);
  assert.ok(titles.some((t) => /change the database command of GET \/users/.test(t)), `SQL injection: ${titles.join(" | ")}`);
  assert.ok(titles.some((t) => /run foreign code on the page GET \/hello/.test(t)), "XSS");
  assert.ok(titles.some((t) => /read files of the server through GET \/file/.test(t)), "path traversal");
  const proven = e.problems.filter((p) => p.area === "security" && p.proof === "ran");
  assert.ok(proven.length >= 3, "proven at runtime");
  for (const p of proven) assert.ok(p.evidence.some((x) => /Repeat it:/.test(x)), `${p.title} has a repro command`);
  assert.equal(e.verdict, "broken");
});
