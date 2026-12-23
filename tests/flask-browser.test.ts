import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runOneStep } from "../src/agent/examine.ts";
import { projectPython } from "../src/toolbox/install.ts";
import { spawnSync } from "node:child_process";

const html = '<!doctype html><html lang="en"><title>Test</title><main><h1>Home</h1><img src="/missing.png" alt="Missing"><script>fetch("/api/item")</script></main></html>';
const flask = `from flask import Flask, redirect
app = Flask(__name__, static_folder="web", static_url_path="")
@app.route("/")
def index():
    return app.send_static_file("index.html")
@app.route("/api/item")
def item():
    return "unavailable", 418
@app.route("/login")
def login():
    return "Sign in"
`;

test("static review keeps missing assets and does not diagnose an API using static 404s", async t => {
  const root = await mkdtemp(join(tmpdir(), "mtool-static-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  await mkdir(join(root,"web"));
  await writeFile(join(root,"web","index.html"), html);
  const r = await runOneStep(root,"site:web",true);
  assert.match(r.blocked??"",/not verified against an application server/);
  const evidence = r.problems.flatMap(p=>p.evidence).join(" ");
  assert.match(evidence,/missing\.png/);
  assert.doesNotMatch(evidence,/api\/item/);
});

test("the browser uses the owning Flask server, keeps the real response and respects login", async t => {
  const root = await mkdtemp(join(tmpdir(), "mtool-flask-ui-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  const python = projectPython(root);
  if (!python || spawnSync(python,["-c","import flask"]).status!==0) return t.skip("Flask not installed");
  await mkdir(join(root,"web"));
  await writeFile(join(root,"web","index.html"), html);
  await writeFile(join(root,"app.py"), flask);
  const r = await runOneStep(root,"site:web",true);
  assert.equal(r.blocked,null);
  assert.match(r.problems.flatMap(p=>p.evidence).join(" "),/api\/item.*418/);
  await writeFile(join(root,"app.py"), flask.replace('return app.send_static_file("index.html")','return redirect("/login")'));
  const login = await runOneStep(root,"site:web",true);
  assert.match(login.blocked??"",/sign.in|login/i);
});
