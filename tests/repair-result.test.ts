import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startServer } from "../src/server.ts";
import type { Examination } from "../contracts/examination.ts";

test("an approved copy gets the new report and both reports identify the change after restart", async t => {
  const root = await mkdtemp(join(tmpdir(), "mtool-result-"));
  const folder = join(root, "demo-shop");
  await mkdir(folder);
  await writeFile(join(folder, "a.js"), "export const total = 1;");
  const options = { output: join(root, "results"), memory: join(root, "memory.json") };
  let server = await startServer(0, options);
  t.after(async () => { await server.close(); await rm(root, { recursive: true, force: true, maxRetries: 5 }); });
  const endpoint = () => server.url + "/api/examinations";
  const post = async (path: string, body: object) => {
    const res = await fetch(endpoint() + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.ok(res.ok);
    return await res.json() as { examination_id: string; folder?: string; applied?: {folder: string} };
  };
  const get = async (id: string) => await (await fetch(endpoint() + "/" + id)).json() as Examination;
  const done = async (id: string) => (await fetch(endpoint() + "/" + id + "/events")).text();
  const { examination_id: id } = await post("", {folder, allow_runs:false});
  await done(id);
  const problem = (await get(id)).problems.find(p=>p.preview?.status === "ready" && p.preview.file === "CHANGELOG.md")!;
  const change = await post("/"+id+"/problems/"+problem.id+"/apply",{plan_id:problem.repair!.plan_id,into_new_folder:true});
  await done(change.examination_id);
  await server.close();
  server = await startServer(0, options);
  const after = await get(change.examination_id), before = await get(id);
  assert.equal(after.folder, change.applied!.folder);
  assert.equal(change.folder, after.folder);
  assert.equal(before.folder, folder);
  assert.ok(before.problems.some(p => p.id === problem.id));
  assert.ok(!after.problems.some(p => p.title === problem.title));
  assert.equal(after.repair_result?.behavior?.status,"unverified");
  assert.equal(after.repair_result?.file, "CHANGELOG.md");
  assert.equal(before.last_repair?.report, after.examination_id);
  assert.deepEqual(before.last_repair, after.repair_result);
  await assert.rejects(readFile(join(folder, "CHANGELOG.md")), {code:"ENOENT"});
  // After an undo, neither report may still say that the change is applied.
  assert.equal((await post("/"+id+"/problems/"+problem.id+"/undo",{folder:change.applied!.folder}) as unknown as {status:string}).status, "undone");
  assert.equal((await get(id)).last_repair, undefined);
  assert.ok((await get(change.examination_id)).repair_result?.undone);
});
