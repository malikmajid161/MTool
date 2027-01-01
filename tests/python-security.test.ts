import assert from "node:assert/strict";
import { test } from "node:test";
import { pythonSecurityChecks } from "../src/health/python-security.ts";

const f = (file: string, text: string) => ({ file, text, lines: text.split("\n") });
const titles = (text: string, file = "app.py") => pythonSecurityChecks([f(file, text)]).map((p) => p.title);

test("pickle.loads is always flagged", () => {
  const t = titles("import pickle\nobj = pickle.loads(req.data)\n");
  assert.ok(t.some((x) => /pickle is used to deserialize/.test(x)));
});

test("yaml.load without SafeLoader", () => {
  const a = titles("import yaml\nyaml.load(stream)\n");
  assert.ok(a.some((x) => /yaml.load is called without SafeLoader/.test(x)));
  const b = titles("import yaml\nyaml.safe_load(stream)\n");
  assert.ok(!b.some((x) => /yaml.load/.test(x)));
  const c = titles("import yaml\nyaml.load(stream, Loader=yaml.SafeLoader)\n");
  assert.ok(!c.some((x) => /yaml.load/.test(x)));
});

test("subprocess shell=True with a built string is command injection", () => {
  const t = titles("import subprocess\nsubprocess.run('ls ' + path, shell=True)\n");
  assert.ok(t.some((x) => /shell=True and a built string/.test(x)));
  const t2 = titles("import subprocess\nsubprocess.run('ls -la', shell=True)\n");
  assert.ok(t2.some((x) => /is called with shell=True/.test(x)) && !t2.some((x) => /built string/.test(x)));
});

test("Flask DEBUG=True and a hardcoded Django SECRET_KEY", () => {
  const a = titles("from flask import Flask\napp = Flask(__name__)\napp.run(debug=True, host='0.0.0.0')\n");
  assert.ok(a.some((x) => /Flask app.run is called with debug=True/.test(x)));
  const b = titles("SECRET_KEY = 'django-insecure-abcdef1234567890'\n", "settings.py");
  assert.ok(b.some((x) => /SECRET_KEY is written in the code/.test(x)));
});

test("requests verify=False", () => {
  const t = titles("import requests\nrequests.get(url, verify=False)\n");
  assert.ok(t.some((x) => /disables TLS verification/.test(x)));
});

test("random.random() near a token variable is flagged", () => {
  const t = titles("import random\ntoken = ''.join(str(random.random()) for _ in range(4))\n");
  assert.ok(t.some((x) => /random module is used for a value that protects access/.test(x)));
});
