import assert from "node:assert/strict";
import { test } from "node:test";
import { securityChecks } from "../src/health/security-checks.ts";

const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
const titles = (text: string, file = "x.js") => securityChecks([f(file, text)]).map((p) => p.title);

test("path traversal: fs.readFile with user input without a safe-path check", () => {
  const t = titles("import fs from 'node:fs';\napp.get('/file/:name', (req, res) => { fs.readFile(req.params.name, (e, d) => res.end(d)); });\n");
  assert.ok(t.some((x) => /safe-path check/.test(x)), t.join("|"));
  // Safe version doesn't fire
  const t2 = titles("import fs from 'node:fs';\nimport path from 'node:path';\nconst root = '/srv';\napp.get('/file/:name', (req, res) => { const p = path.resolve(root, req.params.name); if (!p.startsWith(root)) return res.sendStatus(403); fs.readFile(p, (e, d) => res.end(d)); });\n");
  assert.ok(!t2.some((x) => /safe-path check/.test(x)), "guarded version should not fire");
});

test("command injection: exec with a string built from user input", () => {
  const t = titles("import { exec } from 'child_process';\napp.get('/run', (req, res) => { exec('ls ' + req.query.dir, (e, d) => res.end(d)); });\n");
  assert.ok(t.some((x) => /shell command is built from user input/.test(x)), t.join("|"));
});

test("xss: innerHTML from user input, and dangerouslySetInnerHTML in JSX", () => {
  const a = titles("document.getElementById('x').innerHTML = req.query.msg;\n");
  assert.ok(a.some((x) => /innerHTML is set from user input/.test(x)));
  const b = titles("function C({ req }) { return <div dangerouslySetInnerHTML={{ __html: req.body.html }} />; }\n", "c.jsx");
  assert.ok(b.some((x) => /dangerouslySetInnerHTML receives user input/.test(x)));
});

test("unsafe dynamic code: eval, new Function, setTimeout('code')", () => {
  const t = titles("eval(x); new Function('a', 'return a+1'); setTimeout('alert(1)', 500);\n");
  assert.ok(t.some((x) => /eval is called/.test(x)));
  assert.ok(t.some((x) => /new Function/.test(x)));
  assert.ok(t.some((x) => /setTimeout is called with a string/.test(x)));
});

test("insecure random near a security-sensitive word", () => {
  const t = titles("const token = Math.random().toString(36).slice(2);\n");
  assert.ok(t.some((x) => /Math.random is used for a value that protects access/.test(x)), t.join("|"));
  // Not near a security word — should stay quiet.
  const t2 = titles("const particleVelocity = Math.random() * 10;\n");
  assert.ok(!t2.length);
});
