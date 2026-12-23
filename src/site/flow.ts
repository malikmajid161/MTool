import { join } from "node:path";
import type { Browser, Locator } from "playwright-core";
import type { SiteFlow, SiteFlowResult, SiteStep } from "../../contracts/site.ts";
import { shorten } from "./findings.ts";

const label = (s: SiteStep) =>
  s.action === "goto" ? `Open ${s.target}` : s.action === "fill" ? `Fill "${s.target}"${s.secret ? "" : ` with "${s.value}"`}` : s.action === "click" ? `Press "${s.target}"` : `Expect the text "${s.target}"`;

/** A result can take longer than a click, for example when a server works on it. */
const RESULT_PATIENCE_MS = 45_000;

/** Runs the owner's own steps. Values marked secret never reach a message or a picture. */
export async function runFlow(browser: Browser, flow: SiteFlow, siteUrl: string, file: { folder: string; name: string; url: string }, timeout: number, patience = timeout < 10_000 ? timeout : RESULT_PATIENCE_MS): Promise<SiteFlowResult> {
  const result: SiteFlowResult = { name: flow.name, outcome: "passed", screenshot: null, steps: flow.steps.map((s) => ({ label: label(s), outcome: "not_run", message: "", duration_ms: 0 })) };
  const secrets = flow.steps.filter((s) => s.secret && s.value).map((s) => s.value!);
  const clean = (text: string) => secrets.reduce((t, secret) => t.replaceAll(secret, "[hidden]"), text);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  const mask: Locator[] = [];
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    let already = -1;
    for (const [i, step] of flow.steps.entries()) {
      const entry = result.steps[i]!;
      const started = performance.now();
      try {
        if (step.action === "goto") {
          const response = await page.goto(new URL(step.target, siteUrl).href, { timeout: 30_000 });
          if (response && response.status() >= 400) throw new Error(`The page answered with status ${response.status()}`);
        } else if (step.action === "fill") {
          const field = page.getByLabel(step.target).or(page.getByPlaceholder(step.target)).first();
          if (step.secret) mask.push(field);
          const isList = await field.evaluate((e) => e.localName === "select", undefined, { timeout }).catch(() => false);
          await (isList ? field.selectOption({ label: step.value! }) : field.fill(step.value!)).catch((e: Error) => { throw e.name === "TimeoutError" ? new Error(`No field named "${step.target}" could be filled${isList ? ` with the option "${step.value}"` : ""}`) : e; });
        } else if (step.action === "click") {
          const next = flow.steps[i + 1];
          // An older result with the same text would otherwise pass for the new one.
          if (next?.action === "expect_text" && (await page.getByText(next.target).filter({ visible: true }).count())) already = i + 1;
          await page.getByRole("button", { name: step.target }).or(page.getByRole("link", { name: step.target })).or(page.getByRole("checkbox", { name: step.target })).or(page.getByRole("radio", { name: step.target })).first().click()
            .catch((e: Error) => { throw e.name === "TimeoutError" ? new Error(`No button, link or checkbox named "${step.target}" could be pressed`) : e; });
        } else {
          await page.getByText(step.target).filter({ visible: true }).first().waitFor({ timeout: Math.max(timeout, patience) })
            .catch((e: Error) => { throw e.name === "TimeoutError" ? new Error(`The text "${step.target}" did not appear at ${page.url()}`) : e; });
          if (already === i) throw new Error(`"${step.target}" was already on the page before the last click, so it cannot show that the click worked. Expect a text that appears only afterwards`);
        }
        entry.outcome = "passed";
      } catch (e) {
        entry.outcome = result.outcome = "failed";
        entry.message = clean(shorten((e as Error).message.split("\n")[0]!));
      }
      entry.duration_ms = Math.round(performance.now() - started);
      if (entry.outcome === "failed") break;
    }
    // A page can repeat a secret as plain text, so such a page is not pictured.
    const visible = await page.locator("body").innerText({ timeout: 2000 }).catch(() => "");
    if (!secrets.some((s) => visible.includes(s))) {
      await page.screenshot({ path: join(file.folder, `${file.name}.png`), mask, timeout: 10_000 }).then(() => { result.screenshot = file.url; }, () => {});
    }
  } finally { await context.close(); }
  return result;
}
