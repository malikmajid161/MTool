import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Examination } from "../contracts/examination.ts";
import type { WorkspaceEvent } from "../contracts/workspace.ts";
import { bigChange, difference, snapshot } from "../src/agent/big-change.ts";
import { newExamination } from "../src/agent/examine.ts";
import { Workspace, type StartRequest } from "../src/agent/workspace.ts";
import { startServer } from "../src/server.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 30_000) => { const end = Date.now() + ms; while (!(await ok())) { if (Date.now() > end) assert.fail(`Never happened: ${what}`); await wait(20); } };
const project = async () => { const root = await mkdtemp(join(tmpdir(), "mtool-ws-")); await mkdir(join(root, "src")); await writeFile(join(root, "package.json"), '{"name":"x","version":"1.0.0","type":"module"}'); await writeFile(join(root, "src/a.js"), "export const a = 1;\n"); return root; };
const add = (root: string, n: number, name = "new") => Promise.all(Array.from({ length: n }, (_, i) => writeFile(join(root, "src", `${name}${i}.js`), `export const v = ${i};\n`)));

/** A workspace whose examinations are recorded and finish when told, one line of time per folder. */
function recorded(work: (r: StartRequest) => Promise<void> = async () => {}) {
  const runs: string[] = [];
  const ws = new Workspace({ settle_ms: 120, rest_ms: 0, examine: async (r) => { const e: Examination = newExamination(r.folder, r.allow_runs); await r.started(e.examination_id); runs.push(r.folder); await work(r); return Object.assign(e, { status: "finished", summary: "ok" }); } });
  return { ws, runs, state: () => ws.folders()[0]! };
}

test("big and small changes are told apart, and small ones add up", async () => {
  const root = await project();
  try {
    const before = await snapshot(root), look = async () => bigChange(difference(before, await snapshot(root)));
    assert.equal(await look(), null);
    await add(root, 4); assert.equal(await look(), null, "4 new files are small");
    await add(root, 1, "fifth"); assert.equal(await look(), "5 files added");
    await mkdir(join(root, "node_modules/x"), { recursive: true });
    const calm = await snapshot(root);
    for (let i = 0; i < 50; i++) await writeFile(join(root, "node_modules/x", `${i}.js`), "1");
    for (let i = 0; i < 50; i++) await writeFile(join(root, "src", `photo${i}.png`), "1");
    assert.equal(bigChange(difference(calm, await snapshot(root))), null, "packages and pictures do not count");
    await writeFile(join(root, "schema.sql"), "CREATE TABLE t (id INT);");
    assert.equal(bigChange(difference(calm, await snapshot(root))), "schema.sql added", "one key file is enough");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("many files added at once start exactly one new examination; a small edit starts none", async () => {
  const root = await project(), { ws, runs, state } = recorded();
  try {
    ws.connect(root, false);
    await until("first examination", () => state().status === "watching");
    assert.equal(runs.length, 1, "connecting starts the first one");
    await wait(300);
    await writeFile(join(root, "src/a.js"), "export const a = 2222;\n");
    await until("small change is shown", () => state().pending.changed === 1);
    assert.equal(runs.length, 1, "and starts nothing");
    for (let i = 0; i < 6; i++) { await add(root, 5, `batch${i}-`); await wait(40); }
    await until("second examination", () => state().examinations === 2);
    await wait(500);
    assert.equal(runs.length, 2, "30 files copied in 6 portions are one change");
    assert.equal(state().reason, "30 files added, 1 file changed");
    assert.equal(state().pending.added, 0);
  } finally { ws.close(); await rm(root, { recursive: true, force: true }); }
});

test("files added while an examination runs are not lost", async () => {
  const root = await project(); let first = true;
  const { ws, runs, state } = recorded(async () => { if (first) { first = false; await add(root, 8); await wait(400); } });
  try { ws.connect(root, false); await until("follow-up", () => runs.length === 2); await until("rest", () => state().status === "watching"); assert.equal(state().reason, "8 files added"); }
  finally { ws.close(); await rm(root, { recursive: true, force: true }); }
});

test("a removed folder is no longer examined, and a failed examination is shown and can recover", async () => {
  const root = await project(); let fail = true;
  const { ws, runs, state } = recorded(async () => { if (fail) throw new Error("disk is full"); });
  try {
    ws.connect(root, false);
    await until("error", () => state().status === "error");
    assert.equal(state().message, "disk is full");
    fail = false; await add(root, 6);
    await until("recovery", () => state().status === "watching" && state().examinations === 1);
    assert.equal(state().message, null);
    const n = runs.length; ws.remove(root); await add(root, 9, "late"); await wait(500);
    assert.equal(runs.length, n); assert.deepEqual(ws.folders(), []);
  } finally { ws.close(); await rm(root, { recursive: true, force: true }); }
});

test("through the real server: two folders, real examinations one after the other, then a big change finds the new problem", { timeout: 180_000 }, async () => {
  const a = await project(), b = await project(), out = await mkdtemp(join(tmpdir(), "mtool-wsout-"));
  const s = await startServer(0, { output: out, memory: join(out, "memory.json") }), stop = new AbortController(), events: WorkspaceEvent[] = [];
  const post = (path: string, body: object) => fetch(`${s.url}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const folders = async () => (await (await fetch(`${s.url}/api/workspace`)).json() as { folders: { folder: string; status: string; examination_id: string; examinations: number; reason: string; problems: number }[] }).folders;
  try {
    const res = await fetch(`${s.url}/api/workspace/events`, { signal: stop.signal });
    void (async () => { let text = ""; for await (const part of res.body!.pipeThrough(new TextDecoderStream())) { text += part; const lines = text.split("\n\n"); text = lines.pop()!; for (const l of lines) events.push(JSON.parse(l.slice(6))); } })().catch(() => {});
    assert.equal((await post("workspace", { folder: "nope" })).status, 400);
    assert.equal((await post("workspace/remove", { folder: a })).status, 404);
    assert.equal((await post("workspace", { folder: a })).status, 202);
    assert.equal((await post("workspace", { folder: b })).status, 202);
    await until("both examined", async () => (await folders()).every((x) => x.status === "watching"), 90_000);
    let running = 0; // never two at once
    const now = new Map<string, string>();
    for (const e of events) if (e.kind === "folder") { now.set(e.state.folder, e.state.status); running = Math.max(running, [...now.values()].filter((x) => x === "running").length); }
    assert.equal(running, 1);
    assert.equal(events[0]!.kind, "snapshot");
    assert.ok(events.some((e) => e.kind === "step" && /Secrets/.test(e.step)));

    const report = await (await fetch(`${s.url}/api/examinations/${(await folders())[0]!.examination_id}`)).json() as Examination;
    assert.equal(report.status, "finished");
    assert.ok(report.steps.filter((x) => x.status === "skipped").every((x) => x.checked === undefined), "a skipped step claims no files");
    assert.ok(report.steps.some((x) => x.status === "done" && x.checked!.files >= 2));

    await add(a, 11);
    await writeFile(join(a, "src/db.js"), "export const q = (n) => `SELECT * FROM users WHERE name = '${n}'`;\n");
    await until("examined again by itself", async () => (await folders())[0]!.examinations === 2, 90_000);
    const [fa, fb] = await folders();
    assert.equal(fa!.reason, "12 files added"); assert.equal(fb!.examinations, 1, "the other folder is left alone");
    const second = await (await fetch(`${s.url}/api/examinations/${fa!.examination_id}`)).json() as Examination;
    assert.ok(second.problems.some((p) => p.place?.file === "src/db.js" && p.state === "new" && p.step === "database"), "the new problem is in the new report, under the step that found it");
    assert.ok(second.steps.find((x) => x.id === "database")!.checked!.names!.includes("src/db.js"), "the step names the files it covers");
  } finally { stop.abort(); await s.close(); for (const f of [a, b, out]) await rm(f, { recursive: true, force: true, maxRetries: 5 }); }
});
