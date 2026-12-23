import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isForApi, rewrite } from "../src/page-server.ts";
import { parseManifest } from "../src/manifest.ts";
import { outputFor } from "../src/project.ts";

const HOME = fileURLToPath(new URL("..", import.meta.url)), PACKAGES = join(HOME, "ui", "node_modules");
const mtool = (args: string[], answers: string[] = []) => new Promise<{ code: number | null; output: string }>((done) => {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(HOME, "src", "cli.ts"), ...args], { cwd: HOME, env: process.env });
  let output = ""; child.stdout.on("data", (d) => (output += d)); child.stderr.on("data", (d) => (output += d)); child.stdin.end(answers.map((a) => `${a}\n`).join("")); child.once("close", (code) => done({ code, output }));
});

test("requests of the page go to the API, and its files to its own server", () => {
  const is = (method: string, url: string, dest?: string) => isForApi({ method, url, headers: dest ? { "sec-fetch-dest": dest } : {} });
  assert.equal(is("POST", "/api/x"), true); assert.equal(is("GET", "/api/x", "empty"), true);
  assert.equal(is("GET", "/", "document"), false); assert.equal(is("GET", "/src/main.jsx", "script"), false); assert.equal(is("GET", "/@vite/client", "empty"), false);
  assert.equal(rewrite('fetch("http://localhost:5000/a")', ["http://localhost:5000"], "http://127.0.0.1:9"), 'fetch("http://127.0.0.1:9/a")');
});

test("a React page and its API are set up together, and an API that already runs is never touched", { timeout: 240_000, skip: !existsSync(join(PACKAGES, "vite")) && "the packages of ui/ are not installed" }, async () => {
  const folder = await mkdtemp(join(tmpdir(), "mtool-react-")), touched: string[] = [];
  // Stands for the developer's own server with real data.
  const real = http.createServer((q, r) => { touched.push(q.url!); r.end("{}"); });
  const free = await new Promise<boolean>((done) => real.once("error", () => done(false)).listen(5000, "127.0.0.1", () => done(true)));
  try {
    await cp(join(HOME, "samples", "react-express"), folder, { recursive: true });
    await symlink(join(HOME, "node_modules"), join(folder, "server", "node_modules"), "junction"); await symlink(PACKAGES, join(folder, "client", "node_modules"), "junction");
    await writeFile(join(folder, "client", ".env"), "VITE_API_URL=http://localhost:5000\n");
    const setup = await mtool(["init", folder], ["yes", "/", "Ali", "2", "false", "Ali", "2", "true", "", "", "", "", "10000", "11600"]);
    assert.equal(setup.code, 0, setup.output);
    const m = parseManifest(await readFile(join(folder, "mtool.manifest.json"), "utf8"));
    assert.equal(m.app.folder, "server"); assert.equal(m.page!.folder, "client"); assert.deepEqual(m.page!.api_urls, ["http://localhost:5000"]);
    const found = await mtool(["investigate", "current", "--project", folder]);
    assert.match(found.output, /It fails when breakfast is true\. The wrong value is written at server\/index\.js:\d+/);
    if (free) assert.deepEqual(touched, []);
  } finally { real.closeAllConnections(); real.close(); await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); await rm(outputFor(folder), { recursive: true, force: true }); }
});
