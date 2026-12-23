import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { projectId } from "../src/project.ts";
import { Watcher } from "../src/watch.ts";

let root: string, one: string, two: string;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "mtool-watch-"));
  one = join(root, "one"); two = join(root, "two");
  await mkdir(join(one, "src"), { recursive: true });
  await mkdir(join(one, "node_modules"));
  await writeFile(join(one, "mtool.manifest.json"), "{}");
  await cp(one, two, { recursive: true });
});
after(() => rm(root, { recursive: true, force: true }));
const until = async (done: () => boolean) => { for (let i = 0; i < 60 && !done(); i++) await sleep(50); return done(); };

test("several saves start one check, and only for the watched folder", async () => {
  const runs: string[] = [];
  const w = new Watcher(one, projectId(one), async (build) => { runs.push(build); return `c${runs.length}`; }, 150);
  try {
    await w.start("current");
    await sleep(100);
    // The same project in a second folder was the case that tested the wrong code.
    await writeFile(join(two, "src", "a.js"), "1");
    await writeFile(join(one, "node_modules", "x.js"), "1");
    await writeFile(join(one, "notes.txt"), "1");
    await sleep(500);
    assert.deepEqual(runs, []);
    await writeFile(join(one, "src", "a.js"), "1");
    await writeFile(join(one, "src", "a.js"), "2");
    assert.ok(await until(() => runs.length > 0));
    await sleep(400);
    assert.deepEqual(runs, ["current"]);
    assert.deepEqual([w.state.last_change?.file, w.state.last_check_id, w.state.checks_started], ["src/a.js", "c1", 1]);
    w.stop();
    await writeFile(join(one, "src", "a.js"), "3");
    await sleep(400);
    assert.equal(runs.length, 1, "nothing runs after the stop");
  } finally { w.stop(); }
});
test("a change during another job is checked afterwards", async () => {
  let busy = true, runs = 0;
  const w = new Watcher(one, "p", async () => { if (busy) throw new Error("busy"); runs++; return "c"; }, 100);
  try {
    await w.start("current");
    await sleep(100);
    await writeFile(join(one, "src", "b.js"), "1");
    assert.ok(await until(() => /another job/.test(w.state.message)));
    busy = false;
    assert.ok(await until(() => runs === 1));
  } finally { w.stop(); }
});
test("two folders with the same settings have different identities", () => assert.notEqual(projectId(one), projectId(two)));
