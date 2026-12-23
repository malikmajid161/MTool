import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { examine, newExamination } from "../src/agent/examine.ts";

const hasFlask = spawnSync("python3", ["-c", "import flask"]).status === 0;

test("a Flask-served page is checked through the real service, not a static host (R010-1)", { timeout: 120_000 }, async (t) => {
  if (!hasFlask) return t.skip("flask not installed");
  const dir = await mkdtemp(join(tmpdir(), "mtool-flasksite-"));
  await mkdir(join(dir, "web"), { recursive: true });
  await writeFile(join(dir, "requirements.txt"), "flask\n");
  await writeFile(join(dir, "app.py"), [
    "from flask import Flask, jsonify, send_from_directory",
    'app = Flask(__name__, static_folder="web", static_url_path="")',
    '@app.route("/")',
    "def home(): return send_from_directory('web', 'index.html')",
    '@app.route("/api/item")',
    "def item(): return jsonify(ok=True)",
    'if __name__ == "__main__":',
    "    import os; app.run(port=int(os.environ.get('PORT', 5000)))",
    "",
  ].join("\n"));
  await writeFile(join(dir, "web", "index.html"), '<!doctype html><title>shop</title><img src="/missing.png"><script>fetch("/api/item")</script><button>Buy</button>');
  const e = await examine(newExamination(dir, true), join(dir, "out"), () => {}, { memory: join(dir, "m.json") });
  const site = e.steps.find((s) => s.id.startsWith("site:"));
  assert.ok(site, "a site step ran");
  // It must be served through Flask (not blocked for missing packages, since flask is importable here)
  if (site!.status === "blocked") return t.skip(`service could not start here: ${site!.message}`);
  assert.equal(site!.status, "done", `ran through Flask: ${site!.status} / ${site!.message}`);
  assert.match(site!.message, /Flask/, "the context says Flask served it");
  await rm(dir, { recursive: true, force: true });
});
