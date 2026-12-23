import { cp, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Check } from "../contracts/evidence.ts";
import type { Investigation, Proposal } from "../contracts/investigation.ts";
import { freePort, kill, launch } from "./environment.ts";
import { HOME, MANIFEST } from "./project.ts";

const FILE = "demo-shop/builds/buggy/save-order.js";
const pause = () => new Promise((r) => setTimeout(r, 400));

/** Finds a bug, tests a fix, approves it, reads the report and undoes it, in a copy of the demo shop that is deleted afterwards. */
export async function fixPath(change: { before: string; after: string }): Promise<{ name: string; ok: boolean; detail: string }[]> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "mtool-fix-"))), port = await freePort(), url = `http://127.0.0.1:${port}/api`, results: { name: string; ok: boolean; detail: string }[] = [];
  const say = (name: string, ok: boolean, detail = "") => { results.push({ name, ok, detail }); if (!ok) throw new Error(`${name}. ${detail}`); };
  await cp(join(HOME, "demo-shop"), join(root, "demo-shop"), { recursive: true });
  await cp(join(HOME, MANIFEST), join(root, MANIFEST));
  await symlink(join(HOME, "node_modules"), join(root, "node_modules"), "junction");
  const server = launch(["node", "--disable-warning=ExperimentalWarning", join(HOME, "src", "cli.ts"), "serve", "--project", root], HOME, { MTOOL_PORT: String(port), ...(process.env.MTOOL_BROWSER && { MTOOL_BROWSER: process.env.MTOOL_BROWSER }) });
  let output = ""; for (const s of [server.stdout!, server.stderr!]) s.on("data", (d) => { output = (output + d).slice(-2000); });
  const post = async (path: string, body: object, expected: number) => { const r = await fetch(`${url}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), text = await r.text(); if (r.status !== expected) throw new Error(`POST ${path} answered ${r.status}, not ${expected}: ${text.slice(0, 300)}`); return JSON.parse(text); };
  const get = async <T,>(path: string) => (await (await fetch(`${url}/${path}`)).json()) as T;
  const until = async <T,>(read: () => Promise<T>, done: (x: T) => boolean) => { for (const end = Date.now() + 180_000; ;) { const x = await read(); if (done(x)) return x; if (Date.now() > end) throw new Error("No result after 3 minutes"); await pause(); } };
  const code = () => readFile(join(root, FILE), "utf8");
  try {
    await until(() => fetch(`${url}/project`).then((r) => r.ok, () => false), Boolean);
    const { project_id, folder } = await get<{ project_id: string; folder: string }>("project");
    say("The copy is tested, not Mtool's own folder", folder === root, folder);
    const { check_id } = await post("checks", { build: "buggy", project_id }, 202) as { check_id: string };
    const check = await until(() => get<Check>(`checks/${check_id}`), (c) => c.status !== "running");
    say("The bug is found", check.verdict === "VIOLATION", check.summary);
    const { investigation_id: id } = await post("investigations", { check_id }, 202) as { investigation_id: string };
    const load = () => get<Investigation>(`investigations/${id}`), inv = await until(load, (i) => i.status !== "running");
    const cause = inv.code.find((c) => c.file === FILE);
    say("The cause is found in the right file", inv.status === "finished" && !!cause, inv.summary);
    const original = await code();
    const added = await post(`investigations/${id}/proposals`, { file: FILE, ...change, explanation: "The discount belongs to the whole order." }, 201) as Proposal;
    await post(`investigations/${id}/proposals/${added.id}/apply`, { plan_id: "0000" }, 400);
    say("An untested change cannot be approved", (await code()) === original);
    const one = async () => (await load()).proposals.find((p) => p.id === added.id)!;
    await post(`investigations/${id}/proposals/${added.id}/run`, {}, 202);
    const tested = await until(one, (p) => p.status !== "running" && p.status !== "waiting");
    say("The change passes in a temporary copy", tested.status === "verified" && !!tested.plan && (await code()) === original, tested.verification?.conclusion);
    await post(`investigations/${id}/proposals/${added.id}/apply`, { plan_id: "0000000000000000" }, 400);
    say("A wrong approval changes nothing", (await code()) === original);
    await post(`investigations/${id}/proposals/${added.id}/apply`, { plan_id: tested.plan!.plan_id }, 202);
    const applied = await until(one, (p) => !!p.applied && p.applied.status !== "applying");
    say("The approved fix is in the project and passed there", applied.applied!.status === "applied" && (await code()) === original.replace(change.before, change.after), applied.applied!.message);
    const report = await (await fetch(`${url}/investigations/${id}/proposals/${added.id}/report`)).text();
    say("The report names the file and the tested cases", report.includes(FILE) && /\|.*failed.*\|.*passed/.test(report));
    await post(`investigations/${id}/proposals/${added.id}/undo`, {}, 200);
    say("Undo returns every byte", (await code()) === original);
    await writeFile(join(root, FILE), `${original}\n// edited later\n`);
    await post(`investigations/${id}/proposals/${added.id}/apply`, { plan_id: tested.plan!.plan_id }, 409);
    say("A file that was edited later is not overwritten", (await code()).endsWith("// edited later\n"));

    const count = async () => (await get<{ check_id: string }[]>("checks")).length, runs = await count();
    await post("watch", { active: true, build: "buggy", project_id: "other" }, 409);
    await post("watch", { active: true, build: "buggy", project_id }, 200);
    await writeFile(join(root, FILE), `${original}\n// saved in the editor\n`);
    await until(count, (n) => n > runs);
    const [latest] = await until(() => get<Check[]>("checks"), (all) => all[0]!.status !== "running");
    say("Saving a file starts a check by itself, only for this project", latest!.verdict === "VIOLATION", latest!.summary);
    await post("watch", { active: false }, 200);
    const last = await count();
    await writeFile(join(root, FILE), original);
    await new Promise((r) => setTimeout(r, 2500));
    say("Nothing starts after watching is turned off", (await count()) === last);
  } catch (e) { if (!results.some((r) => !r.ok)) results.push({ name: "The path could not be completed", ok: false, detail: `${(e as Error).message} ${output.trim().slice(-300)}` }); } finally {
    kill(server); await new Promise((r) => setTimeout(r, 1500)); kill(server, "SIGKILL");
    // Only the link goes. The packages belong to Mtool.
    await unlink(join(root, "node_modules")).catch(() => {});
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {});
  }
  return results;
}
