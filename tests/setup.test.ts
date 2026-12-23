import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FolderList, KnownProject, ProjectInspection, Setup } from "../contracts/setup.ts";
import { projectEnv } from "../src/environment.ts";
import { HOME } from "../src/project.ts";
import { startServer } from "../src/server.ts";
import { supervise, type Message } from "../src/start.ts";

let root: string, shop: string, server: Awaited<ReturnType<typeof startServer>>;
const opened: string[] = [];
const post = async (path: string, body: object) => { const r = await fetch(`${server.url}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() as Record<string, never> & { error?: { code: string; message: string } } }; };
const get = async <T>(path: string) => (await (await fetch(`${server.url}/api/${path}`)).json()) as T;
before(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "mtool-setup-"))); shop = join(root, "shop"); await mkdir(shop);
  await writeFile(join(shop, "package.json"), JSON.stringify({ name: "shop", scripts: { start: "node server.js" }, dependencies: { pg: "1" } }));
  await mkdir(join(shop, "node_modules")); await writeFile(join(shop, "server.js"), "process.env.DATABASE_URL"); await writeFile(join(shop, ".env"), "STRIPE_SECRET_KEY=sk_live_secret\n");
  server = await startServer(0, { output: join(root, "out"), projectList: join(root, "projects.json"), open: (f) => { opened.push(f); }, init: async (folder, d) => {
    d.say("Reading"); if ((await d.ask("Run them?", "no")) !== "yes") return null;
    const total = await d.ask("Correct total", "900"); if (total === "crash") throw new Error("The app did not start");
    return join(folder, `manifest-${total}.json`);
  } });
});
after(async () => { await server.close(); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const waiting = async (id: string) => { for (;;) { const s = await get<Setup>(`setups/${id}`); if (s.status !== "running") return s; await new Promise((r) => setTimeout(r, 20)); } };

test("a folder is inspected without running it, and secrets keep their values to themselves", async () => {
  const { body } = await post("projects/inspect", { folder: shop }), i = body as unknown as ProjectInspection;
  assert.equal(i.ready, false); assert.deepEqual(i.commands, ["node server.js"]); assert.deepEqual(i.disabled, ["STRIPE_SECRET_KEY"]); assert.doesNotMatch(JSON.stringify(i), /sk_live/);
  assert.equal((await post("projects/inspect", { folder: "relative" })).body.error!.code, "invalid_folder");
  assert.equal((await post("projects/open", { folder: shop })).body.error!.code, "not_set_up");
  const list = await get<FolderList>(`folders?path=${encodeURIComponent(root)}`); assert.ok(list.folders.some((f) => f.name === "shop" && f.is_project)); assert.equal(list.parent !== null, true);
});
test("the setup asks one question at a time and accepts each answer once", async () => {
  const { body } = await post("setups", { folder: shop }), id = (body as unknown as { setup_id: string }).setup_id;
  let s = await waiting(id); assert.equal(s.status, "waiting"); assert.equal(s.question!.kind, "yes_no");
  assert.equal((await post(`setups/${id}/answer`, { question_id: "q9", answer: "yes" })).status, 409); assert.equal((await post(`setups/${id}/answer`, { question_id: "q1", answer: "maybe" })).status, 400);
  assert.equal((await post("setups", { folder: shop })).status, 409, "one setup at a time");
  assert.equal((await post(`setups/${id}/answer`, { question_id: "q1", answer: "yes" })).status, 200);
  s = await waiting(id); assert.equal(s.question!.text, "Correct total"); await post(`setups/${id}/answer`, { question_id: "q2", answer: "" });
  s = await waiting(id); assert.equal(s.status, "finished"); assert.match(s.manifest!, /manifest-900/); assert.deepEqual(s.log.map((l) => l.from), ["mtool", "mtool", "user", "mtool", "user"]);
  assert.ok((await get<KnownProject[]>("projects")).some((p) => p.folder === shop));
});
test("no answer means no, and a stop or an error ends the setup", async () => {
  const begin = async () => { for (;;) { const r = await post("setups", { folder: shop }); if (r.status === 202) return (r.body as unknown as { setup_id: string }).setup_id; await new Promise((x) => setTimeout(x, 20)); } };
  let id = await begin(); await waiting(id); await post(`setups/${id}/answer`, { question_id: "q1", answer: "" }); assert.equal((await waiting(id)).status, "stopped");
  id = await begin(); await waiting(id); await post(`setups/${id}/stop`, {}); assert.equal((await waiting(id)).status, "stopped");
  id = await begin(); await waiting(id); await post(`setups/${id}/answer`, { question_id: "q1", answer: "yes" }); await waiting(id); await post(`setups/${id}/answer`, { question_id: "q2", answer: "crash" }); assert.match((await waiting(id)).error!, /did not start/);
});
test("a project that is set up can be opened", async () => {
  const { readFile } = await import("node:fs/promises"); await writeFile(join(shop, "mtool.manifest.json"), await readFile(join(HOME, "mtool.manifest.json"), "utf8"));
  assert.equal((await post("projects/open", { folder: shop })).status, 202); await new Promise((r) => setTimeout(r, 50)); assert.deepEqual(opened, [shop]);
});
test("a project that cannot start brings the last one back", async () => {
  const seen: (string | null)[] = [], plan: { code: number; messages: Message[] }[] = [{ code: 0, messages: [{ ready: "http://127.0.0.1:5001", project: "/a" }, { open: "/b" }] }, { code: 1, messages: [] }, { code: 0, messages: [{ ready: "http://127.0.0.1:5001", project: "/a" }] }], ports: (string | null)[] = [];
  assert.equal(await supervise(async (f, p) => { seen.push(f); ports.push(p); return plan.shift()!; }), 0); assert.deepEqual(seen, [null, "/b", "/a"]); assert.deepEqual(ports, [null, "5001", "5001"]);
});
test("Mtool's own keys never reach a tested app", async () => { assert.deepEqual(await projectEnv(HOME), {}); assert.deepEqual(await projectEnv(shop), { STRIPE_SECRET_KEY: "sk_live_secret" }); });
test("a folder with several projects lists them, each with its own reason", async () => {
  const many = join(root, "work"), put = async (path: string, text: string) => { await mkdir(join(many, path, ".."), { recursive: true }); await writeFile(join(many, path), text); };
  await put("notes/readme.md", "x"); await put("shop/server/package.json", JSON.stringify({ dependencies: { pg: "1" }, scripts: { start: "node a.js" } })); await put("shop/server/a.js", "process.env.DATABASE_URL"); await mkdir(join(many, "shop", "server", "node_modules"));
  await put("study/deep/api/requirements.txt", "fastapi\nsupabase\n"); await put("chat/package.json", JSON.stringify({ dependencies: { express: "1", mongoose: "1" } })); await put("page/package.json", JSON.stringify({ dependencies: { react: "1" } }));
  const i = (await post("projects/inspect", { folder: many })).body as unknown as ProjectInspection, by = Object.fromEntries(i.projects!.map((p) => [p.path, p.problem]));
  assert.match(i.problem!, /holds 4 projects/); assert.equal(i.projects![0]!.path, "shop"); assert.equal(by.shop, null);
  assert.match(by["study/deep"]!, /Supabase/); assert.match(by.chat!, /MongoDB/); assert.match(by.page!, /no server/);
});
