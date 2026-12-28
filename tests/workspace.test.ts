import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkspace, type WorkspaceEvent } from "../src/agent/workspace.ts";

async function project(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "mtool-ws-" + name + "-"));
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "package.json"), `{"name":"${name}","version":"1.0.0","type":"module"}`);
  await writeFile(join(root, "src/a.js"), "export const a = 1;\n");
  return root;
}

test("connecting a folder auto-starts its examination (no button)", async () => {
  const events: WorkspaceEvent[] = [];
  const ws = createWorkspace((e) => events.push(e));
  const root = await project("auto");
  const e = await ws.add(root);
  assert.equal(e.status === "error" ? "error" : "ok", "ok", "examination ran");
  const mine = events.filter((x) => x.folder === e.folder);
  assert.equal(mine[0]!.kind, "added", "first event is 'added' — work begins on connect");
  assert.ok(mine.some((x) => x.kind === "progress" && /file/.test(x.step ?? "")), "progress carries per-step file counts");
  assert.equal(mine.at(-1)!.kind, "done", "ends with done");
  assert.equal(typeof mine.at(-1)!.found, "number", "done reports how many problems were found");
  assert.ok(ws.latest(root), "latest() returns the examination for the folder");
});

test("holds several folders and examines them one after another (never in parallel)", async () => {
  const events: WorkspaceEvent[] = [];
  const ws = createWorkspace((e) => events.push(e));
  const [a, b] = [await project("one"), await project("two")];
  const pa = ws.add(a); const pb = ws.add(b);
  const [ea, eb] = await Promise.all([pa, pb]);
  assert.deepEqual(ws.folders().length, 2, "both folders are held");
  // serial proof: folder A must finish (done) before folder B's first progress runs
  const aDone = events.findIndex((x) => x.folder === ea.folder && x.kind === "done");
  const bFirstProgress = events.findIndex((x) => x.folder === eb.folder && x.kind === "progress");
  assert.ok(aDone !== -1 && bFirstProgress !== -1, "both examined");
  assert.ok(aDone < bFirstProgress, "A finishes before B starts its checks — serial, not parallel");
});
