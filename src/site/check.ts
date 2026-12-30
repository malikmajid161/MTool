import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { APIRequestContext, Browser } from "playwright-core";
import type { SiteCheck, SiteEvent } from "../../contracts/site.ts";
import { openBrowser } from "../capture.ts";
import { newId } from "../store.ts";
import { Findings } from "./findings.ts";
import { runFlow } from "./flow.ts";
import type { SiteRequest } from "./request.ts";
import { inspectControls } from "./interactions.ts";
import { visitPage } from "./visit.ts";

const MAX_LINKS = 300;
const MAX_QUERY_VARIANTS = 3;
const TIME_LIMIT_MS = 15 * 60_000;
/** Opening these can end a session or change data on badly built sites. */
const RISKY = /(^|[\/?&=_.-])(log|sign)[_-]?(out|off)|(^|[\/?&=_.-])(delete|remove|destroy|unsubscribe|cancel|deactivate)([\/?&=_.-]|$)/i;
/** Common answers of sites that refuse automated requests. */
const REFUSES_ROBOTS = new Set([401, 403, 405, 406, 429, 503, 999]);

export function newSiteCheck(request: SiteRequest): SiteCheck {
  return {
    schema_version: 1, site_check_id: newId(), url: request.url, status: "running", started_at: new Date().toISOString(), finished_at: null,
    max_pages: request.max_pages, summary: "The website check is running", counts: { pages: 0, problems: 0, warnings: 0, notes: 0 },
    pages: [], findings: [], flows: [], limits: [], error: null,
  };
}

interface Probe { status: number | null; html: boolean; url: string; reason: string }

async function probe(http: APIRequestContext, url: string): Promise<Probe> {
  const ask = (method: "HEAD" | "GET") => http.fetch(url, { method, timeout: 15_000, maxRedirects: 10 });
  try {
    let response = await ask("HEAD");
    // Some servers answer HEAD wrongly, so an error is confirmed with GET.
    if (response.status() >= 400) response = await ask("GET");
    const answer = { status: response.status(), html: (response.headers()["content-type"] ?? "").includes("html"), url: response.url().split("#")[0]!, reason: `status ${response.status()}` };
    await response.dispose();
    return answer;
  } catch (e) {
    return { status: null, html: false, url, reason: /timeout/i.test((e as Error).message) ? "no answer within 15 seconds" : "no answer" };
  }
}

/** Visits the site page by page. Never throws: a failure is stored in check.error. */
export async function runSiteCheck(check: SiteCheck, request: SiteRequest, output: string, onEvent: (e: SiteEvent) => void = () => {}, options: { stepTimeoutMs?: number } = {}): Promise<SiteCheck> {
  const folder = join(output, check.site_check_id);
  const findings = new Findings();
  const queue: { url: string; from: string }[] = [];
  const seen = new Set<string>([check.url]);
  const visited = new Set<string>();
  const linkedFrom = new Map<string, Set<string>>();
  const probes = new Map<string, Probe>();
  const risky = new Set<string>();
  const refused = new Set<string>();
  const variants = new Map<string, number>();
  let droppedLinks = 0;
  let browser: Browser | undefined;
  const say = (step: string, shot?:string) => onEvent({ shot, type: "progress", step, pages_done: check.pages.length, pages_found: Math.min(check.max_pages, check.pages.length + queue.length), at: new Date().toISOString() });
  const screenshotUrl = (name: string) => `/api/site-checks/${check.site_check_id}/screenshots/${name}`;
  const refresh = () => {
    check.findings = findings.list();
    const count = (s: string) => check.findings.filter((f) => f.severity === s).length;
    check.counts = { pages: check.pages.length, problems: count("problem"), warnings: count("warning"), notes: count("note") };
  };

  try {
    await mkdir(folder, { recursive: true });
    browser = await openBrowser();
    const context = await browser.newContext({ serviceWorkers: "block" });
    let origin = new URL(check.url).origin;
    const recheck = check.recheck;
    if (recheck) {
      const local = origin;
      context.on("response", response => {
        const url = new URL(response.url());
        if (url.origin === local && url.pathname === recheck.path) recheck.status = response.status();
      });
      check.limits.push("Rechecked the home page and its requests only. Links and control interactions were skipped.");
    }
    const deadline = Date.now() + TIME_LIMIT_MS;

    const visit = async (url: string) => {
      say(`Checking ${url}`);
      const { page, links } = await visitPage({ context, url, id: `p${check.pages.length + 1}`, folder, screenshotUrl, findings, limit: (text) => check.limits.push(text) });
      say(`Checked ${page.url}`, page.screenshots.desktop ?? undefined);
      // A page can change its own address, so the asked and the final address both count as visited.
      visited.add(url).add(page.url);
      if (!recheck && page.status && page.status < 400 && page.controls && (page.controls.forms || page.controls.buttons || page.controls.fields)) {
        page.interactions = await inspectControls(browser!, page, folder, screenshotUrl, say, findings);
      }
      check.pages.push(page);
      for (const href of recheck ? [] : links) {
        let link: URL;
        try { link = new URL(href); } catch { continue; }
        if (!/^https?:$/.test(link.protocol)) continue;
        link.hash = "";
        if (link.href === page.url) continue;
        if (link.origin === origin && RISKY.test(link.pathname + link.search)) { risky.add(link.href); continue; }
        (linkedFrom.get(link.href) ?? linkedFrom.set(link.href, new Set()).get(link.href)!).add(page.page_id);
        if (seen.has(link.href)) continue;
        seen.add(link.href);
        // Different query keys can identify different application screens.
        const path = link.origin + link.pathname + "?" + [...new Set(link.searchParams.keys())].sort().map(encodeURIComponent).join("&");
        const count = variants.get(path) ?? 0;
        const variantLimit = check.max_pages === 50 && link.origin === origin ? check.max_pages : MAX_QUERY_VARIANTS;
        if (link.search && count >= variantLimit) { droppedLinks++; continue; }
        if (link.search) variants.set(path, count + 1);
        if (seen.size > MAX_LINKS) { droppedLinks++; continue; }
        queue.push({ url: link.href, from: page.page_id });
      }
      refresh();
      return page;
    };

    const first = await visit(check.url);
    if (first.status === null) throw new Error(`The website did not answer: ${first.error ?? "no response"}`);
    origin = new URL(first.url).origin;
    // A redirect such as http to https changes the site's own address, so its links are sorted again.
    const pages = () => queue.findIndex((l) => new URL(l.url).origin === origin);

    while (queue.length && Date.now() < deadline) {
      const own = check.pages.length < check.max_pages ? pages() : -1;
      const { url } = queue.splice(Math.max(own, 0), 1)[0]!;
      if (new URL(url).origin === origin && RISKY.test(new URL(url).pathname + new URL(url).search)) { risky.add(url); continue; }
      say(`Checking the link ${url}`);
      const answer = await probe(context.request, url);
      probes.set(url, answer);
      const internal = new URL(answer.url).origin === origin;
      if (internal && answer.html && answer.status !== null && answer.status < 400 && check.pages.length < check.max_pages && !visited.has(answer.url)) await visit(answer.url);
    }
    if (queue.length) check.limits.push(`${queue.length} links were not checked because the time limit was reached`);

    for (const [url, answer] of probes) {
      if (answer.status !== null && answer.status < 400) continue;
      const external = new URL(url).origin !== origin;
      if (external && answer.status !== null && REFUSES_ROBOTS.has(answer.status)) { refused.add(url); continue; }
      for (const page_id of linkedFrom.get(url) ?? []) {
        findings.add({ key: url, category: "broken_link", severity: external ? "warning" : "problem", title: external ? "A link to another site does not work" : "A link leads to a missing page", impact: "Visitors who follow this link reach an error.", fix: "Correct the address, remove the link, or restore the page.", page_id, evidence: [`${url}: ${answer.reason}`] });
      }
    }

    for (const [i, flow] of request.flows.entries()) {
      say(`Running your flow "${flow.name}"`);
      const name = `flow${i + 1}`;
      const result = await runFlow(browser, flow, first.url, { folder, name, url: screenshotUrl(name) }, options.stepTimeoutMs ?? 10_000);
      check.flows.push(result);
      const failed = result.steps.find((s) => s.outcome === "failed");
      if (failed) findings.add({ key: flow.name, category: "flow", severity: "problem", title: `Your flow "${flow.name}" does not finish`, impact: "Visitors who follow the same steps can get stuck.", fix: "Open the picture of the failed step and try the step by hand.", page_id: check.pages[0]!.page_id, evidence: [`${failed.label}: ${failed.message}`] });
    }

    refresh();
    const unvisited = [...probes].filter(([, p]) => p.html && p.status !== null && p.status < 400 && new URL(p.url).origin === origin && !visited.has(p.url)).length;
    if (unvisited && check.pages.length >= check.max_pages) check.limits.push(`${unvisited} more pages were found but not opened, because the limit is ${check.max_pages} pages`);
    if (risky.size) check.limits.push(`Skipped because opening them could change something: ${[...risky].slice(0, 10).join(", ")}`);
    if (refused.size) check.limits.push(`${refused.size} links to other sites refused the automated request, so they are not reported as broken: ${[...refused].slice(0, 5).join(", ")}`);
    if (droppedLinks) check.limits.push(`${droppedLinks} similar or extra links were left out`);
    check.limits.push(
      ...(recheck ? [] : ["Automatic checks use desktop native constraints and selected offline clicks. Add flows for submissions, server validation and other actions"]),
      "Automatic rules find only some accessibility problems. Test the main pages with a keyboard as well",
      "Speed was measured once, from this computer and connection",
    );
    const { pages: n, problems, warnings } = check.counts;
    const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
    check.summary = problems || warnings
      ? `${plural(n, "page")} checked: ${plural(problems, "problem")} and ${plural(warnings, "warning")}. Start with: ${check.findings[0]!.title}.`
      : `No problems found in the ${plural(n, "page")} checked.`;
    check.status = "finished";
  } catch (error) {
    Object.assign(check, { status: "error", summary: "The website check could not finish", error: (error as Error).message });
  }
  await browser?.close().catch(() => {});
  check.finished_at = new Date().toISOString();
  await writeFile(join(folder, "site.json"), JSON.stringify(check, null, 2)).catch((e: Error) => { check.error ??= `The result could not be saved: ${e.message}`; });
  onEvent({ type: "done", step: check.summary, pages_done: check.pages.length, pages_found: check.pages.length, at: check.finished_at });
  return check;
}
