import pg from "pg";
import type { Browser, Page, Response } from "playwright-core";
import { setTimeout as sleep } from "node:timers/promises";
import type { Scalar } from "../../contracts/evidence.ts";
import { perform } from "../capture.ts";
import type { Environment } from "../environment.ts";
import { installAudit } from "../investigate/audit.ts";
import type { Step } from "../manifest.ts";
import { InitError } from "./detect.ts";

export interface FormField { input: string; label: string; place: string; type: string; value: string; options: string[]; required: boolean }
export interface PageForm { title: string; fields: FormField[]; submit: { text: string; place: string } }
export interface WrittenRow { operation: string; schema: string; table: string; key: string | null; row: Record<string, Scalar>; types: Record<string, string> }
export interface Observation {
  inputs: Record<string, Scalar>;
  api: { method: string; path: string; status: number; values: Record<string, Scalar> } | null;
  /** Why no usable response was seen. */
  problem: string | null;
  rows: WrittenRow[];
  /** Texts that appeared or changed after the last click. */
  texts: { place: string; text: string }[];
  logs: string[];
}

/** Runs inside the page. Prefers what a reader of the manifest understands: a data-testid, a label, an id. */
const IN_PAGE = `(() => {
  const quote = (v) => '"' + String(v).replace(/["\\\\]/g, "\\\\$&") + '"';
  const only = (s) => { try { return document.querySelectorAll(s).length === 1; } catch { return false; } };
  const path = (e) => {
    if (e.id && only("#" + CSS.escape(e.id))) return "css=#" + CSS.escape(e.id);
    for (const a of ["name", "data-test", "data-cy"]) { const v = e.getAttribute(a); if (v) { const s = e.localName + "[" + a + "=" + quote(v) + "]"; if (only(s)) return "css=" + s; } }
    const parts = [];
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      if (n !== e && n.id && only("#" + CSS.escape(n.id))) { parts.unshift("#" + CSS.escape(n.id)); return "css=" + parts.join(" > "); }
      const same = [...n.parentElement.children].filter((c) => c.localName === n.localName);
      parts.unshift(n.localName + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(n) + 1) + ")" : ""));
    }
    return "css=body > " + parts.join(" > ");
  };
  const place = (e) => { const id = e.getAttribute("data-testid"); return id && only("[data-testid=" + quote(id) + "]") ? id : path(e); };
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const words = (e) => (e?.innerText ?? "").replace(/\\s+/g, " ").trim();
  const labelOf = (e) => { const l = e.labels?.[0]; if (!l) return e.getAttribute("aria-label") ?? ""; const c = l.cloneNode(true); c.querySelectorAll("input,select,textarea").forEach((x) => x.remove()); return c.textContent.replace(/\\s+/g, " ").trim(); };
  return { place, path, visible, words, labelOf };
})()`;

export async function findForms(page: Page): Promise<PageForm[]> {
  const forms = await page.evaluate(`(() => {
    const { path, visible, words, labelOf } = ${IN_PAGE};
    const areas = [...document.forms].filter(visible);
    return (areas.length ? areas : [document.body]).map((area) => {
      const controls = [...area.querySelectorAll("input, select, textarea")].filter((e) => visible(e) && !e.disabled && !["submit", "button", "reset", "image", "file", "radio", "hidden"].includes(e.type));
      const buttons = [...area.querySelectorAll("button, input[type=submit]")].filter((b) => visible(b) && b.type !== "reset");
      const button = buttons.find((b) => b.type === "submit" && area !== document.body) ?? buttons.at(-1);
      const label = (b) => b.localName === "input" ? b.value : words(b);
      return {
        title: words(area.querySelector("h1, h2, h3, legend")) || words(area.previousElementSibling).slice(0, 60) || area.id || "Form",
        fields: controls.map((e) => ({ name: e.name || e.id || labelOf(e) || e.placeholder || e.type, label: labelOf(e) || e.placeholder || e.name || e.id || e.type, place: path(e), type: e.localName === "select" ? "select" : e.type,
          value: e.type === "checkbox" ? String(e.checked) : e.value, options: e.localName === "select" ? [...e.options].filter((o) => !o.disabled).map((o) => o.value) : [], required: e.required })),
        submit: button && { text: label(button), place: path(button) },
      };
    }).filter((f) => f.fields.length && f.submit);
  })()`) as (Omit<PageForm, "fields"> & { fields: (Omit<FormField, "input"> & { name: string })[] })[];
  return forms.map((f) => {
    const used = new Set<string>();
    return { ...f, fields: f.fields.map(({ name, ...field }) => {
      const base = name.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "input";
      let input = base;
      for (let i = 2; used.has(input); i++) input = `${base}_${i}`;
      used.add(input);
      return { input, ...field };
    }) };
  });
}

export const stepsFor = (path: string, form: PageForm): Step[] => [
  { action: "goto", path },
  ...form.fields.map((f): Step => ({ action: "fill", label: f.place, value: `{${f.input}}` })),
  { action: "click", button: form.submit.place },
];

const TEXTS = `(() => {
  const { place, visible, words } = ${IN_PAGE};
  return [...document.body.querySelectorAll("*")].filter((e) => !["script", "style", "option", "select", "textarea", "button"].includes(e.localName) && visible(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && words(e).length <= 200)
    .map((e) => ({ place: place(e), text: words(e) }));
})()`;

/** Every simple value of a JSON answer with its path. Lists are left out, because a rule compares one value. */
export function flatten(body: unknown, path = "", depth = 0): Record<string, Scalar> {
  if (!body || typeof body !== "object" || Array.isArray(body) || depth > 4) return {};
  return Object.assign({}, ...Object.entries(body).map(([k, v]) => k.includes(".") ? {} : v !== null && typeof v === "object" ? flatten(v, `${path}${k}.`, depth + 1) : { [`${path}${k}`]: v as Scalar }));
}

const text = (v: unknown): Scalar => v === null || v === undefined ? null : typeof v === "object" ? JSON.stringify(v) : (v as Scalar);

async function writtenRows(url: string): Promise<WrittenRow[]> {
  const client = new pg.Client({ connectionString: url, application_name: "mtool" });
  await client.connect();
  try {
    const { rows } = await client.query(`SELECT operation, table_name, after FROM mtool_audit.writes WHERE after IS NOT NULL ORDER BY id`);
    const result: WrittenRow[] = [];
    for (const r of rows) {
      const { rows: info } = await client.query(`SELECT c.table_schema, c.column_name, c.data_type, EXISTS (SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.table_constraints t USING (constraint_schema, constraint_name)
        WHERE t.constraint_type = 'PRIMARY KEY' AND k.table_schema = c.table_schema AND k.table_name = c.table_name AND k.column_name = c.column_name) AS is_key
        FROM information_schema.columns c WHERE c.table_name = $1 AND c.table_schema NOT LIKE 'mtool_%' ORDER BY c.ordinal_position`, [r.table_name]);
      const keys = info.filter((c) => c.is_key);
      result.push({ operation: r.operation, schema: info[0]?.table_schema ?? "public", table: r.table_name, key: keys.length === 1 ? keys[0].column_name : null,
        row: Object.fromEntries(Object.entries(r.after as object).map(([k, v]) => [k, text(v)])), types: Object.fromEntries(info.map((c) => [c.column_name, c.data_type])) });
    }
    return result;
  } finally { await client.end(); }
}

/** Uses the form once like a visitor and records what the API answered, what was saved and what the page showed. */
export async function observe(browser: Browser, env: Environment, steps: Step[], inputs: Record<string, Scalar>): Promise<Observation> {
  await env.reset();
  await installAudit(env.databaseUrl);
  const logStart = env.logs.length;
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const own = new URL(env.baseUrl).origin;
    const sent: Response[] = [];
    for (const step of steps.slice(0, -1)) await perform(page, step, inputs, env.baseUrl);
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    const before = new Set(((await page.evaluate(TEXTS)) as Observation["texts"]).map((t) => `${t.place}\n${t.text}`));
    page.on("response", (r) => { if (!["GET", "OPTIONS", "HEAD"].includes(r.request().method())) sent.push(r); });
    await perform(page, steps.at(-1)!, inputs, env.baseUrl);
    for (const end = Date.now() + 8000; !sent.length && Date.now() < end;) await sleep(100);
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    await sleep(500);

    let api: Observation["api"] = null, problem: string | null = null;
    for (const r of sent) {
      if (new URL(r.url()).origin !== own) { problem ??= `The page sent its request to ${new URL(r.url()).origin}, which is not the app that Mtool started`; continue; }
      const body: unknown = await r.json().catch(() => null);
      if (!body) { problem ??= `${r.request().method()} ${new URL(r.url()).pathname} did not answer with JSON`; continue; }
      api = { method: r.request().method(), path: new URL(r.url()).pathname, status: r.status(), values: flatten(body) };
      if (r.ok()) break;
    }
    if (!sent.length) problem = "The page sent no request after the click. A required field may be empty or invalid";
    else if (api && api.status >= 400) problem = `${api.method} ${api.path} answered with status ${api.status}: ${Object.values(api.values).filter((v) => typeof v === "string").join(". ").slice(0, 300)}`;
    else if (api) problem = null;
    const after = (await page.evaluate(TEXTS).catch(() => [])) as Observation["texts"];
    return { inputs, api, problem, rows: await writtenRows(env.databaseUrl), texts: after.filter((t) => !before.has(`${t.place}\n${t.text}`)), logs: env.logs.slice(logStart) };
  } finally { await context.close(); }
}

const FORM_PATIENCE_MS = 20_000;
/** A page of React is empty at first. A page server also prepares its packages during the first visit and then loads the page again. */
export async function openForms(browser: Browser, env: Environment, path: string): Promise<PageForm[]> {
  const page = await browser.newPage(), errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("response", (r) => { if (r.status() >= 400) errors.push(`${new URL(r.url()).pathname} answered ${r.status()}`); });
  try {
    await page.goto(env.baseUrl + path);
    for (const end = Date.now() + FORM_PATIENCE_MS; ;) {
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
      const forms = await findForms(page).catch(() => []);
      if (forms.length) return forms;
      if (Date.now() > end) break;
      await sleep(300);
    }
    if (errors.length) throw new InitError(`No form was found on ${path}, and the page has errors: ${[...new Set(errors)].slice(0, 3).join(". ")}`);
    return [];
  } finally { await page.close(); }
}
