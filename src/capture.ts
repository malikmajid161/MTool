import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";
import { chromium, type Browser, type Locator, type Page, type Response } from "playwright-core";
import type { DatabaseReading, DatabaseStage, Run, Scalar } from "../contracts/evidence.ts";
import type { Environment } from "./environment.ts";
import { emptyRun } from "./evidence.ts";
import type { ApiField, Case, Manifest, Place, Shown, Step } from "./manifest.ts";

const now = () => new Date().toISOString();
const firstLine = (e: unknown) => (e as Error).message.split("\n")[0]!;

/** Uses a browser that is already installed, so nothing extra is downloaded. */
export async function openBrowser(): Promise<Browser> {
  const path = process.env.MTOOL_BROWSER;
  if (path) return chromium.launch({ executablePath: path });
  for (const channel of ["chrome", "msedge", undefined]) {
    try { return await chromium.launch({ channel }); } catch { /* try the next one */ }
  }
  throw new Error("No browser found. Install Chrome or Edge, or set MTOOL_BROWSER to a Chromium executable.");
}

const isCss = (place: Place) => place.startsWith("css=");
export const locate = (page: Page, place: Place): Locator => (isCss(place) ? page.locator(place) : page.getByTestId(place));

/** The first number of a text, without currency and thousands separators. */
export function firstNumber(text: string): string | null {
  const m = /-?\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/.exec(text);
  return m ? m[0].replace(/,/g, "") : null;
}

async function readShown(page: Page, shown: Shown): Promise<string | null> {
  const element = locate(page, typeof shown === "string" ? shown : shown.at);
  if (!(await element.count())) return null;
  const text = (await element.first().innerText()).trim();
  return typeof shown === "string" ? text : firstNumber(text);
}

export function readApi(body: unknown, field: ApiField): { name: string; value: unknown } {
  const { name, path } = typeof field === "string" ? { name: field, path: field } : field;
  return { name, value: path.split(".").reduce<unknown>((o, key) => (o && typeof o === "object" ? (o as Record<string, unknown>)[key] : undefined), body) };
}

export async function perform(page: Page, step: Step, inputs: Record<string, Scalar>, baseUrl: string) {
  if (step.action === "goto") await page.goto(baseUrl + step.path);
  else if (step.action === "click") await (isCss(step.button) ? page.locator(step.button) : page.getByRole("button", { name: step.button, exact: true })).click();
  else {
    const value = step.value.replace(/\{(\w+)\}/g, (_, key: string) => {
      if (!(key in inputs)) throw new Error(`Case has no input "${key}"`);
      return String(inputs[key]);
    });
    const field = isCss(step.label) ? page.locator(step.label) : page.getByLabel(step.label, { exact: true });
    const kind = await field.evaluate((e) => (e instanceof HTMLSelectElement ? "select" : e instanceof HTMLInputElement && e.type === "checkbox" ? "checkbox" : "text"));
    if (kind === "select") await field.selectOption(value);
    else if (kind === "checkbox") await field.setChecked(value === "true");
    else await field.fill(value);
  }
}

const scalar = (v: unknown): Scalar =>
  v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : (v as Scalar);

function parseJson(text: string | null): unknown {
  try { return text === null ? null : JSON.parse(text); } catch { return text; }
}

export function changedFields(first: DatabaseReading["row"], last: DatabaseReading["row"]): string[] {
  const names = new Set([...Object.keys(first ?? {}), ...Object.keys(last ?? {})]);
  return [...names].filter((name) => first?.[name] !== last?.[name]);
}

async function readDatabase(env: Environment, manifest: Manifest, id: Scalar): Promise<DatabaseStage> {
  const { sql } = manifest.database;
  const client = new pg.Client({ connectionString: env.databaseUrl });
  await client.connect();
  try {
    const read = async (): Promise<DatabaseReading> => {
      await client.query("BEGIN READ ONLY");
      try {
        const { rows } = await client.query(sql, [id]);
        if (rows.length > 1) throw new Error(`The query returned ${rows.length} rows for one ID`);
        return { observed_at: now(), row: rows[0] ? Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, scalar(v)])) : null };
      } finally { await client.query("ROLLBACK"); }
    };
    const deadline = Date.now() + manifest.timeouts.database_wait_ms;
    let first = await read();
    while (!first.row && Date.now() < deadline) { await sleep(100); first = await read(); }
    const readings = [first];
    if (first.row) { await sleep(manifest.timeouts.settle_ms); readings.push(await read()); }
    const last = readings.at(-1)!;
    const changed_fields = changedFields(first.row, last.row);
    return { captured: true, sql, params: [id], readings, changed_after_first_reading: changed_fields.length > 0, changed_fields, fields: last.row ?? {} };
  } finally { await client.end(); }
}

export interface CaptureOptions {
  browser: Browser; env: Environment; manifest: Manifest; runId: Run["run_id"]; testCase: Pick<Case, "role" | "label" | "inputs" | "expected">;
  screenshotFile: string; screenshotUrl: string; /** Runs after the reset and before the first step. */ onReady?: () => Promise<void>; onStep: (step: string) => void;
}

/** Resets the data, performs the flow once and records what each stage shows. */
export async function captureRun(o: CaptureOptions): Promise<Run> {
  const { env, manifest, testCase } = o;
  const run = emptyRun(o.runId, testCase.role, testCase.label, testCase.inputs);
  run.expected = testCase.expected;
  run.database.sql = manifest.database.sql;
  o.onStep("Resetting the test database");
  await env.reset();
  await o.onReady?.();
  const logStart = env.logs.length;

  const context = await o.browser.newContext({ viewport: { width: 900, height: 600 }, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(manifest.timeouts.step_ms);
    const responses: Response[] = [];
    page.on("response", (r) => {
      if (r.request().method() === manifest.api.method && new URL(r.url()).pathname === manifest.api.path) responses.push(r);
    });

    o.onStep("Performing the steps in the browser");
    try {
      for (const step of manifest.flow) await perform(page, step, testCase.inputs, env.baseUrl);
      // The element may already show an older text, so the answer of the API comes first.
      for (const end = Date.now() + 3000; !responses.length && Date.now() < end;) await sleep(50);
      await responses[0]?.finished();
      const outcome = locate(page, manifest.browser.outcome).first();
      await outcome.waitFor();
      const read = async () => ({ outcome: (await outcome.innerText()).trim(), fields: Object.fromEntries(await Promise.all(Object.entries(manifest.browser.fields).map(async ([k, v]) => [k, await readShown(page, v)]))) as Record<string, Scalar> });
      let seen = await read();
      for (let i = 0; i < 10; i++) {
        await sleep(100);
        const next = await read();
        const same = JSON.stringify(next) === JSON.stringify(seen);
        seen = next;
        if (same) break;
      }
      Object.assign(run.browser, seen);
      run.browser.captured = true;
    } catch (e) { run.problems.push(`Browser step failed: ${firstLine(e)}`); }
    run.browser.observed_at = now();
    try {
      await writeFile(o.screenshotFile, await page.screenshot());
      run.browser.screenshot = o.screenshotUrl;
    } catch (e) { run.problems.push(`Screenshot failed: ${firstLine(e)}`); }

    o.onStep("Reading the API response");
    if (responses.length > 1) run.problems.push(`The browser sent ${responses.length} matching requests; the first one was used`);
    const response = responses[0];
    if (!response) run.problems.push(`The browser sent no ${manifest.api.method} ${manifest.api.path} request`);
    else {
      const request = response.request();
      const body = parseJson(await response.text().catch(() => null));
      run.api = {
        captured: true, observed_at: now(), method: request.method(), path: manifest.api.path, status: response.status(),
        request_body: parseJson(request.postData()), response_body: body,
        fields: Object.fromEntries(manifest.api.fields.map((f) => readApi(body, f)).map(({ name, value }) => [name, scalar(value)])),
      };
      if (!response.ok()) {
        const line = env.logs.slice(logStart).find((l) => l.trim());
        run.problems.push(`The API answered with status ${response.status()}${line ? `. App log: ${line.trim()}` : ""}`);
      }
    }
  } finally { await context.close(); }

  const id = run.api.fields[manifest.database.param] ?? null;
  if (id === null) run.problems.push(`The API gave no ${manifest.database.param}, so the database row could not be looked up`);
  else {
    o.onStep("Reading the saved row");
    try { run.database = await readDatabase(env, manifest, id); }
    catch (e) { run.problems.push(`Database read failed: ${firstLine(e)}`); }
    run.logs = env.logs.slice(logStart).filter((line) => line.includes(String(id)));
  }
  return run;
}
