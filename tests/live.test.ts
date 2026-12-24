import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchProject, type LiveEvent } from "../src/agent/live.ts";

/** Collect events until `until` is satisfied or a timeout; always aborts the watcher at the end. */
function collect(root: string, until: (events: LiveEvent[]) => boolean, ms = 4000): Promise<LiveEvent[]> {
  return new Promise((resolve) => {
    const events: LiveEvent[] = [], ctrl = new AbortController();
    const done = () => { ctrl.abort(); resolve(events); };
    const timer = setTimeout(done, ms);
    watchProject(root, (e) => { events.push(e); if (until(events)) { clearTimeout(timer); done(); } }, ctrl.signal);
  });
}

test("a changed file with a static problem streams a line-level finding within the debounce window", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-live-"));
  const events = collect(root, (es) => es.some((e) => e.kind === "finding"));
  // give the watcher a moment to attach, then write a file with an empty catch (a 'reliability' static finding)
  await new Promise((r) => setTimeout(r, 200));
  await writeFile(join(root, "handler.js"), "try {\n  risky();\n} catch (e) {}\n");
  const got = await events;
  const finding = got.find((e) => e.kind === "finding");
  assert.ok(got.some((e) => e.kind === "watching"), "emits a watching event first");
  assert.ok(finding, "a finding streamed after the change");
  assert.equal(finding!.file, "handler.js", "the finding names the changed file");
  assert.ok((finding!.finding!.line ?? 0) >= 1, "the finding carries a line number");
  await rm(root, { recursive: true, force: true });
});

test("a clean file yields a clear with zero findings; a non-source file is ignored", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-live2-"));
  const events = collect(root, (es) => es.some((e) => e.kind === "count"));
  await new Promise((r) => setTimeout(r, 200));
  await writeFile(join(root, "notes.txt"), "just text, not watched\n"); // ignored extension
  await writeFile(join(root, "clean.js"), "export const ok = 1;\n"); // watched, no static problem
  const got = await events;
  const count = got.find((e) => e.kind === "count" && e.file === "clean.js");
  assert.ok(count, "a count event arrived for the source file");
  assert.equal(count!.count, 0, "a clean file reports zero findings");
  assert.ok(!got.some((e) => e.file === "notes.txt"), "the non-source file produced no events");
  await rm(root, { recursive: true, force: true });
});

test("abort stops the watcher (no events after)", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-live3-"));
  const seen: LiveEvent[] = [], ctrl = new AbortController();
  watchProject(root, (e) => seen.push(e), ctrl.signal);
  await new Promise((r) => setTimeout(r, 150));
  ctrl.abort();
  const before = seen.length;
  await writeFile(join(root, "after.js"), "try{}catch(e){}\n");
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(seen.length, before, "no events are emitted after abort");
  await rm(root, { recursive: true, force: true });
});

test("a finding on an imported file carries its blast radius (live + context join)", async () => {
  const root = await mkdtemp(join(tmpdir(), "mtool-live4-"));
  // core.js is imported by two files; a problem introduced in core.js should report importers >= 2
  await writeFile(join(root, "a.js"), "import './core.js';\n");
  await writeFile(join(root, "b.js"), "import './core.js';\n");
  await writeFile(join(root, "core.js"), "export const ok = 1;\n");
  await new Promise((r) => setTimeout(r, 400)); // let the context graph build at watch start
  const events = collect(root, (es) => es.some((e) => e.kind === "finding" && e.file === "core.js"), 5000);
  await new Promise((r) => setTimeout(r, 250));
  await writeFile(join(root, "core.js"), "export const ok = 1;\ntry { x(); } catch (e) {}\n"); // introduce empty catch
  const got = await events;
  const finding = got.find((e) => e.kind === "finding" && e.file === "core.js");
  assert.ok(finding, "a finding streamed for core.js");
  assert.ok((finding!.finding!.impact?.importers ?? 0) >= 2, `blast radius attached (>=2), got ${finding!.finding!.impact?.importers}`);
  await rm(root, { recursive: true, force: true });
});
