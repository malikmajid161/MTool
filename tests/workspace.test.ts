import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Examination } from "../contracts/examination.ts";
import type { WorkspaceEvent } from "../contracts/workspace.ts";
import { bigChange, difference, snapshot } from "../src/agent/big-change.ts";
import { newExamination } from "../src/agent/examine.ts";
import { Workspace, type Finished, type StartRequest } from "../src/agent/workspace.ts";
import { startServer } from "../src/server.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 30_000) => { const end = Date.now() + ms; while (!(await ok())) { if (Date.now() > end) assert.fail(`Never happened: ${what}`); await wait(20); } };
const project = async () => { const root = await mkdtemp(join(tmpdir(), "mtool-ws-")); await mkdir(join(root, "src")); await writeFile(join(root, "package.json"), '{"name":"x","version":"1.0.0","type":"module"}'); await writeFile(join(root, "src/a.js"), "export const a = 1;\n"); return root; };
const add = (root: string, n: number, name = "new") => Promise.all(Array.from({ length: n }, (_, i) => writeFile(join(root, "src", `${name}${i}.js`), `export const v = ${i};\n`)));

/** A workspace whose examinations are recorded and finish when told, one line of time per folder. */
function recorded(work: (r: StartRequest) => Promise<void> = async () => {}, settle_ms = 120) {
  const runs: string[] = [];
  const ws = new Workspace({ settle_ms, rest_ms: 0, examine: async (r) => { const e: Examination = newExamination(r.folder, r.allow_runs); await r.started(e.examination_id); runs.push(r.folder); await work(r); return Object.assign(e, { status: "finished", summary: "ok" }); } });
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
    for (const built of ["dist-electron/win-unpacked", "server-dist/_internal"]) { await mkdir(join(root, "app", built), { recursive: true }); for (let i = 0; i < 20; i++) await writeFile(join(root, "app", built, `${i}.py`), "1"); }
    assert.equal(bigChange(difference(calm, await snapshot(root))), null, "a packaged copy of the app is not a change of the app");
    await writeFile(join(root, "schema.sql"), "CREATE TABLE t (id INT);");
    assert.equal(bigChange(difference(calm, await snapshot(root))), "schema.sql added", "one key file is enough");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("many files added at once start exactly one new examination; a small edit starts none", async () => {
  const root = await project(), { ws, runs, state } = recorded(undefined, 1500);
  // A slow disk can take longer than the pause between two portions, so the quiet time is far longer than it.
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
    await wait(2000);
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

test("folders are remembered after a restart, and examined again only when there is a reason", async () => {
  const quiet = await project(), changed = await project(), store = await mkdtemp(join(tmpdir(), "mtool-store-")), runs: string[] = [], ends: Finished[] = [];
  const open = (rules = "1") => new Workspace({ store, rules, settle_ms: 80, rest_ms: 0, finished: (f) => ends.push(f), examine: async (r) => { const e = newExamination(r.folder, r.allow_runs); await r.started(e.examination_id); runs.push(r.folder); return Object.assign(e, { status: "finished" as const, summary: "ok" }); } });
  const idle = (w: Workspace) => until("idle", () => w.folders().length > 0 && w.folders().every((x) => x.status === "watching"));
  try {
    let w = open(); w.connect(quiet, false); w.connect(changed, true); await idle(w); await w.close();
    assert.equal(runs.length, 2);
    await add(changed, 6);
    w = open(); await w.ready;
    assert.deepEqual(w.folders().map((x) => x.folder).sort(), [quiet, changed].sort());
    assert.equal(w.folders().find((x) => x.folder === changed)!.allow_runs, true, "the permission is kept");
    assert.equal(w.folders().find((x) => x.folder === quiet)!.allow_runs, false, "and never given by itself");
    await until("the changed folder", () => runs.length === 3); await wait(300); await idle(w);
    assert.equal(runs[2], changed); assert.equal(ends.at(-1)!.reason, "6 files added");
    await w.setNotifications(false); await w.close();

    w = open(); await w.ready; await wait(300); assert.equal(runs.length, 3, "nothing changed, nothing runs"); assert.equal(w.notifications, false); await w.close();
    w = open("2"); await until("new rules", () => runs.length === 5); await idle(w);
    assert.equal(w.folders()[0]!.reason, "Mtool's checks were updated");
    w.remove(quiet); await w.close();
    await rm(changed, { recursive: true, force: true });
    w = open("2"); await w.ready;
    assert.equal(w.folders().length, 1, "a disconnected folder stays away"); assert.equal(w.folders()[0]!.status, "error"); assert.match(w.folders()[0]!.message!, /not found/);
    w.remove(changed); await w.close();
    assert.deepEqual(await readdir(store), ["settings.json"]);
  } finally { for (const f of [quiet, changed, store]) await rm(f, { recursive: true, force: true }); }
});

test("text from a project cannot leave its place in a notification", async () => {
  const { toast } = await import("../src/notify.ts");
  const xml = toast({ title: `</text><action x="1"/>`, text: "a & b \u0007", url: `http://127.0.0.1/?a=1&b="` });
  assert.ok(!xml.includes("<action")); assert.equal(xml.match(/<text>/g)!.length, 2); assert.ok(!xml.includes("\u0007")); assert.ok(xml.includes("a=1&#38;b=&#34;"));
});

test("Windows accepts the notification", { skip: process.platform !== "win32" }, async () => {
  const { notify } = await import("../src/notify.ts");
  const r = await notify({ title: "Mtool test", text: "12 files added", url: "http://127.0.0.1:4317/" });
  assert.deepEqual(r, { shown: true, message: "" });
});

test("through the real server: two folders, real examinations one after the other, then a big change finds the new problem", { timeout: 180_000 }, async () => {
  const notices: { title: string; text: string; url: string }[] = [];
  const a = await project(), b = await project(), out = await mkdtemp(join(tmpdir(), "mtool-wsout-"));
  const s = await startServer(0, { output: out, memory: join(out, "memory.json"), notify: async (n) => { notices.push(n); return { shown: true, message: "" }; } }), stop = new AbortController(), events: WorkspaceEvent[] = [];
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

    const notice = notices.at(-1)!;
    assert.match(notice.title, /12 files added/); assert.match(notice.text, /new finding.*A value is written into the text of a query/);
    assert.equal(notice.url, `${s.url}/?examination=${fa!.examination_id}`);
    const n = notices.length;
    assert.equal(((await (await post("workspace/notifications", { on: false })).json()) as { on: boolean }).on, false);
    assert.equal((await post("workspace/notifications", { on: "yes" })).status, 400);
    await add(b, 7); await until("the other folder", async () => (await folders())[1]!.examinations === 2, 90_000);
    assert.equal(notices.length, n, "switched off means silent");
  } finally { stop.abort(); await s.close(); for (const f of [a, b, out]) await rm(f, { recursive: true, force: true, maxRetries: 5 }); }
});
