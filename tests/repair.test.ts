import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { examine, newExamination } from "../src/agent/examine.ts";
import { applyRepair } from "../src/agent/fix.ts";

let root: string, model: http.Server, port: number;
// A fake OpenAI-style model that returns the one correct change for the sum bug.
before(async () => {
  root = await mkdtemp(join(tmpdir(), "mtool-repair-"));
  model = http.createServer((q, r) => {
    let body = ""; q.on("data", (d) => (body += d)).on("end", () => {
      const asked = JSON.parse(body).messages.map((m: { content: string }) => m.content).join(" ");
      const answer = /a - b/.test(asked) ? { file: "src/sum.js", before: "a - b", after: "a + b" } : { file: "", before: "", after: "" };
      r.writeHead(200, { "Content-Type": "application/json" });
      r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }], usage: { total_tokens: 10 } }));
    });
  });
  await new Promise<void>((d) => model.listen(0, "127.0.0.1", d));
  port = (model.address() as { port: number }).port;
  process.env.MTOOL_AI_KEY = "test-key";
  process.env.MTOOL_AI_URL = `http://127.0.0.1:${port}/v1`;
  process.env.MTOOL_AI_MODEL = "test-model";
});
after(async () => { delete process.env.MTOOL_AI_KEY; delete process.env.MTOOL_AI_URL; model.closeAllConnections(); model.close(); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test("a model proposes a fix, a real re-run proves it, and apply makes it stick", { timeout: 90_000 }, async () => {
  const shop = join(root, "shop"); await mkdir(join(shop, "src"), { recursive: true }); await mkdir(join(shop, "tests"), { recursive: true });
  await writeFile(join(shop, "package.json"), JSON.stringify({ name: "shop", type: "module", scripts: { test: "node --test --test-reporter=tap tests/*.test.js" } }));
  await writeFile(join(shop, "package-lock.json"), '{"lockfileVersion":3,"packages":{}}');
  await writeFile(join(shop, "src", "sum.js"), "export const sum = (a, b) => a - b;\n");
  await writeFile(join(shop, "tests", "sum.test.js"), 'import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { sum } from "../src/sum.js";\ntest("adds", () => assert.equal(sum(1, 1), 2));\n');
  const out = join(root, "out"), mem = join(root, "m.json");

  // Without a proof the fix is never attached: run with ai off first.
  delete process.env.MTOOL_AI_KEY;
  const noAi = await examine(newExamination(shop, true), out, () => {}, { memory: mem });
  assert.equal(noAi.problems.find((p) => p.title === "Test fails: adds")!.repair, undefined, "no fix without the model");
  process.env.MTOOL_AI_KEY = "test-key";

  const e = await examine(newExamination(shop, true), out, () => {}, { memory: mem, ai: true, fresh: true });
  const bug = e.problems.find((p) => p.title === "Test fails: adds")!;
  assert.ok(bug.repair?.verified, `a proven fix is attached: ${JSON.stringify(e.limits)}`);
  assert.match(bug.repair!.diff, /-.*a - b[\s\S]*\+.*a \+ b/);
  // The folder is untouched until the user approves.
  assert.ok((await readFile(join(shop, "src", "sum.js"), "utf8")).includes("a - b"));
  const applied = await applyRepair(e, bug.id, bug.repair!.plan_id, out);
  assert.equal(applied.status, "applied", applied.message);
  assert.equal((await readFile(join(shop, "src", "sum.js"), "utf8")).trim(), "export const sum = (a, b) => a + b;");
  // A wrong plan_id is refused.
  await assert.rejects(applyRepair(e, bug.id, "wrong", out), /match/);
});
