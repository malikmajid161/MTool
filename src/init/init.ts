import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import type { Scalar } from "../../contracts/evidence.ts";
import { openBrowser } from "../capture.ts";
import { startEnvironment, type Environment } from "../environment.ts";
import { parseManifest, type Manifest } from "../manifest.ts";
import { MANIFEST } from "../project.ts";
import { derive } from "./derive.ts";
import { detect, InitError, type Detection } from "./detect.ts";
import { observe, openForms, stepsFor, type FormField, type PageForm } from "./observe.ts";

/** How init talks to the developer. An empty answer takes the default. */
export interface Dialog { say(text: string): void; ask(question: string, fallback?: string): Promise<string> }

const yes = (answer: string) => /^(y|yes|haan|han|ha)$/i.test(answer.trim());

function toInput(field: FormField, answer: string): Scalar {
  if (field.type === "checkbox") return String(yes(answer) || answer === "true");
  if (field.type === "number" || field.type === "range") {
    if (answer !== "" && !Number.isFinite(Number(answer))) throw new InitError(`"${answer}" is not a number, but ${field.label} needs one`);
    return answer === "" ? "" : Number(answer);
  }
  if (field.type === "select" && !field.options.includes(answer)) throw new InitError(`${field.label} has no option "${answer}". Options: ${field.options.join(", ")}`);
  return answer;
}

async function askCase(d: Dialog, form: PageForm, previous?: Record<string, Scalar>): Promise<Record<string, Scalar>> {
  const inputs: Record<string, Scalar> = {};
  for (const f of form.fields) {
    const fallback = String(previous?.[f.input] ?? (f.type === "checkbox" ? f.value : f.value || f.options.find(Boolean) || ""));
    for (;;) {
      const answer = await d.ask(`  ${f.label}${f.type === "checkbox" ? " (true or false)" : f.options.length ? ` (${f.options.slice(0, 8).join(", ")})` : ""}`, fallback);
      try { inputs[f.input] = toInput(f, answer); break; } catch (e) { d.say(`  ${(e as Error).message}`); }
    }
  }
  return inputs;
}

const base = (found: Detection): Manifest => ({
  name: found.name, app: { ...(found.app_folder && { folder: found.app_folder }), start: found.start, ready_path: "/", ...(Object.keys(found.env).length && { env: found.env }) },
  ...(found.setup_sql.length && { setup_sql: found.setup_sql }), ...(found.setup.length && { setup: found.setup }),
  ...(found.page && { page: found.page }),
  builds: [{ id: "current", label: "Current code", env: {} }], source: ["."], cases: [], neutral: {}, known_cases: [], flow: [],
  browser: { outcome: "", fields: {} }, api: { method: "", path: "", fields: [] }, database: { sql: "", param: "" }, link_field: "", kinds: {}, stage_rules: [], primary_rule: "",
  timeouts: { step_ms: 10_000, database_wait_ms: 3000, settle_ms: 500, start_ms: 60_000 },
});

const show = (inputs: Record<string, Scalar>) => Object.entries(inputs).map(([k, v]) => `${k} ${v === "" ? "empty" : v}`).join(", ");

/** Writes the manifest of a project from what the project does, not from guesses about its code. Returns the path, or null when the developer stops. */
export async function initProject(folder: string, d: Dialog): Promise<string | null> {
  const target = join(folder, MANIFEST);
  if (await access(target).then(() => true, () => false) && !yes(await d.ask(`${MANIFEST} already exists. Replace it?`, "no"))) return null;
  const found = await detect(folder);
  const manifest = base(found);

  d.say(`\nProject: ${found.name}`);
  d.say("Mtool will run these commands of the project on this computer, with a temporary database that it deletes afterwards:");
  for (const f of found.setup_sql) d.say(`  SQL file ${f}`);
  for (const c of [...found.setup, found.start]) d.say(`  ${c.join(" ")}${found.app_folder ? ` (in ${found.app_folder})` : ""}`);
  if (found.page) d.say(`  ${found.page.start.join(" ")} (in ${found.page.folder})`);
  if (found.disabled.length) d.say(`These secrets are replaced for the test, so that nothing is paid, sent or published: ${found.disabled.join(", ")}`);
  for (const n of found.notes) d.say(`Note: ${n}`);
  if (!yes(await d.ask("Run them?", "no"))) return null;

  const path = await d.ask("Address of the page with the form", "/");
  let env: Environment | undefined, browser: Browser | undefined;
  try {
    d.say("Starting the app");
    env = await startEnvironment({ ...manifest, app: { ...manifest.app, ready_path: path } }, "current", folder, folder);
    browser = await openBrowser();
    const forms = await openForms(browser, env, path);
    if (!forms.length) throw new InitError(`No form with a button was found on ${path}. If the page needs a login, automatic setup cannot reach it yet`);
    let form = forms[0]!;
    if (forms.length > 1) {
      forms.forEach((f, i) => d.say(`  ${i + 1}. ${f.title}: ${f.fields.map((x) => x.label).join(", ")}`));
      const n = Number(await d.ask("Which form has the bug?", "1"));
      if (!forms[n - 1]) throw new InitError("There is no form with that number");
      form = forms[n - 1]!;
    }
    d.say("\nValues that WORK:");
    const working = await askCase(d, form);
    d.say("\nValues that show the BUG:");
    const failing = await askCase(d, form, working);
    if (show(working) === show(failing)) throw new InitError("Both cases have the same values, so there is nothing to compare");

    manifest.app.ready_path = path;
    manifest.flow = stepsFor(path, form);
    d.say(`\nUsing the form three times and watching the page, the API and the database`);
    const seen = [];
    for (const inputs of [working, working, failing]) seen.push(await observe(browser, env, manifest.flow, inputs));
    const draft = derive(seen as Parameters<typeof derive>[0]);
    Object.assign(manifest, { api: draft.api, database: draft.database, browser: draft.browser, link_field: draft.link, kinds: draft.kinds });

    d.say(`\n${draft.api.method} ${draft.api.path} saves one row in ${draft.table}. These values should agree. Confirm each rule:`);
    for (const s of draft.suggestions) {
      d.say(`\n  ${s.rule.statement}\n    working: ${s.working[0]} and ${s.working[1]}\n    bug:     ${s.failing[0]} and ${s.failing[1]}${s.differs ? "   <- they differ here" : ""}`);
      if (yes(await d.ask("  Must these always agree?", s.likely ? "yes" : "no"))) manifest.stage_rules.push(s.rule);
    }
    if (!manifest.stage_rules.length) throw new InitError("No rule was confirmed, so there is nothing to test");
    manifest.primary_rule = (manifest.stage_rules.find((r) => r.right.source === "database") ?? manifest.stage_rules[0]!).id;

    // Without a correct value, a wrong API that is saved and shown faithfully looks healthy.
    const main = manifest.stage_rules.find((r) => r.id === manifest.primary_rule)!.left.field;
    const apiPath = manifest.api.fields.map((f) => (typeof f === "string" ? { name: f, path: f } : f)).find((f) => f.name === main)!.path;
    d.say(`\nWhat is the CORRECT ${main}? Work it out yourself, because the app may be wrong. Leave both empty to skip.`);
    const expected: (string | null)[] = [];
    for (const [name, o] of [["working case", seen[0]!], ["bug case", seen[2]!]] as const) expected.push((await d.ask(`  Correct value in the ${name} (the API says ${o.api!.values[apiPath]})`, "")).trim() || null);
    const value = (text: string): Scalar => (Number.isFinite(Number(text)) ? Number(text) : text);
    const known = expected.every((e) => e !== null);
    if (known) manifest.stage_rules.unshift({ id: `correct-${main.replace(/_/g, "-")}`, statement: `The API answers with the correct ${main}.`, left: { source: "expected", field: main }, right: { source: "api", field: main } });
    else d.say("  Skipped. Mtool will compare the stages with each other, but cannot tell whether the API itself is right.");
    manifest.cases = [
      { role: "working", label: show(working), inputs: working, expected: known ? { [main]: value(expected[0]!) } : {} },
      { role: "failing", label: show(failing), inputs: failing, expected: known ? { [main]: value(expected[1]!) } : {} },
    ];
    manifest.neutral = working;
  } finally {
    await browser?.close().catch(() => {});
    await env?.stop().catch(() => {});
  }
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  parseManifest(text);
  await writeFile(target, text);
  return target;
}
