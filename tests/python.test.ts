import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { detect } from "../src/init/detect.ts";
import { withPython } from "../src/environment.ts";
import { parseManifest } from "../src/manifest.ts";
import { outputFor } from "../src/project.ts";

const HOME = fileURLToPath(new URL("..", import.meta.url)), BIN = process.platform === "win32" ? "Scripts" : "bin";
const mtool = (args: string[], answers: string[] = []) => new Promise<{ code: number | null; output: string }>((done) => {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(HOME, "src", "cli.ts"), ...args], { cwd: HOME, env: process.env });
  let output = ""; child.stdout.on("data", (d) => (output += d)); child.stderr.on("data", (d) => (output += d)); child.stdin.end(answers.map((a) => `${a}\n`).join("")); child.once("close", (code) => done({ code, output }));
});

test("Python projects are read with the same safety rules", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mtool-py-"));
  try {
    await writeFile(join(folder, "requirements.txt"), "flask\nsqlalchemy\npsycopg\n");
    await assert.rejects(detect(folder), /packages are not installed/);
    await mkdir(join(folder, ".venv", BIN), { recursive: true }); await mkdir(join(folder, "shop"));
    await writeFile(join(folder, "shop", "app.py"), 'import os\napi = Flask(__name__)\nurl = os.environ.get("DB_URL", "postgresql+psycopg://localhost/shop")\nkey = os.getenv("STRIPE_KEY")\n');
    const d = await detect(folder);
    assert.deepEqual(d.start, ["python", "-m", "flask", "--app", "shop.app:api", "run", "--port", "{port}"]);
    assert.deepEqual(d.env, { DB_URL: "postgresql+psycopg://{db_user}:{db_password}@{db_host}:{db_port}/{db_name}", STRIPE_KEY: "mtool-disabled" });
    await writeFile(join(folder, "shop", "app.py"), 'api = Flask(__name__)\nengine = create_engine("postgresql+psycopg://me:x@db.example/shop")\n');
    await assert.rejects(detect(folder), /shop\/app\.py, line 2 always connects to one fixed database/);
    assert.deepEqual(withPython(["node", "x"], folder), ["node", "x"]);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("a FastAPI project is set up and its bug is found in Python code", { timeout: 300_000, skip: !process.env.MTOOL_TEST_PYTHON && "set MTOOL_TEST_PYTHON=1" }, async () => {
  const folder = await mkdtemp(join(tmpdir(), "mtool-fastapi-"));
  try {
    await cp(join(HOME, "samples", "fastapi-tickets"), folder, { recursive: true });
    for (const [program, ...args] of [[process.platform === "win32" ? "python" : "python3", "-m", "venv", ".venv"], [join(folder, ".venv", BIN, "python"), "-m", "pip", "install", "-q", "-r", "requirements.txt"]] as [string, ...string[]][]) { const r = spawnSync(program, args, { cwd: folder, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); }
    const setup = await mtool(["init", folder], ["yes", "/", "Ali", "2", "false", "Ali", "2", "true", "", "", "", "2400", "1920"]);
    assert.equal(setup.code, 0, setup.output); parseManifest(await readFile(join(folder, "mtool.manifest.json"), "utf8"));
    assert.match((await mtool(["investigate", "current", "--project", folder])).output, /It fails when student is true\. The wrong value is written at main\.py:32/);
  } finally { await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); await rm(outputFor(folder), { recursive: true, force: true }); }
});
