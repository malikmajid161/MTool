import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { AxeResults } from "axe-core";
import type { BrowserContext, Page, Request } from "playwright-core";
import type { SitePage } from "../../contracts/site.ts";
import { identity } from "./identity.ts";
import { shorten, type Findings } from "./findings.ts";

const AXE = readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const firstLine = (e: unknown) => shorten((e as Error).message.split("\n")[0]!.replace(/^page\.goto: /, ""));
export const isLocalHost = (host: string) => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])|\.(local|test|localhost)$/i.test(host);

/** Runs before the page's own scripts, so early paints and shifts are counted. */
const OBSERVE = `(() => {
  const m = (window.__mtool = { paint: null, shift: 0, moved: [] });
  const watch = (type, use) => { try { new PerformanceObserver((l) => l.getEntries().forEach(use)).observe({ type, buffered: true }); } catch { /* this browser does not measure it */ } };
  watch("largest-contentful-paint", (e) => (m.paint = e.startTime));
  watch("layout-shift", (e) => { if (e.hadRecentInput) return; m.shift += e.value; for (const s of e.sources ?? []) if (s.node?.outerHTML && m.moved.length < 5) m.moved.push(s.node.cloneNode(false).outerHTML); });
})()`;

export interface Visit { page: SitePage; links: string[] }
export interface VisitOptions { context: BrowserContext; url: string; id: string; folder: string; screenshotUrl: (name: string) => string; findings: Findings; limit?: (text: string) => void }

export async function visitPage(o: VisitOptions): Promise<Visit> {
  const { id, findings } = o;
  const result: SitePage = {
    page_id: id, url: o.url, title: "", status: null, error: null, screenshots: { desktop: null, mobile: null },
    metrics: { first_byte_ms: null, dom_ready_ms: null, load_ms: null, largest_paint_ms: null, layout_shift: null, requests: 0, bytes: 0 },
  };
  const page = await o.context.newPage();
  const scriptErrors: string[] = [];
  const failed: { url: string; reason: string }[] = [];
  const insecure = new Set<string>();
  const finished: Request[] = [];
  page.on("pageerror", (e) => scriptErrors.push(`${e.name}: ${e.message}${/\((.+?:\d+:\d+)\)|at (\S+:\d+:\d+)/.exec(e.stack ?? "")?.[0].replace(/^at /, " at ") ?? ""}`));
  page.on("request", (r) => { result.metrics.requests++; if (r.url().startsWith("http:")) insecure.add(r.url()); });
  page.on("requestfinished", (r) => finished.push(r));
  page.on("requestfailed", (r) => { const why = r.failure()?.errorText ?? "failed"; if (why !== "net::ERR_ABORTED") failed.push({ url: r.url(), reason: why }); });
  page.on("response", (r) => { if (r.status() >= 400 && !r.request().isNavigationRequest()) failed.push({ url: r.url(), reason: `status ${r.status()}` }); });
  await page.addInitScript(OBSERVE);

  try {
    await page.setViewportSize(DESKTOP);
    let response;
    try { response = await page.goto(o.url, { waitUntil: "load", timeout: 30_000 }); }
    catch (e) {
      result.error = firstLine(e);
      findings.add({ key: `load ${o.url}`, category: "page_error", severity: "problem", title: "A page does not load", impact: "Visitors cannot open this page.", fix: "Open the page yourself and check the server log for the same time.", page_id: id, evidence: [`${o.url}: ${result.error}`] });
      return { page: result, links: [] };
    }
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    result.status = response?.status() ?? null;
    result.url = page.url().split("#")[0]!;
    result.title = await page.title();
    if (result.status && result.status >= 400) {
      findings.add({ key: `status ${result.url}`, category: "page_error", severity: "problem", title: `A page answers with status ${result.status}`, impact: "Visitors see an error in place of the page.", fix: "Restore the page or redirect its address to a working page.", page_id: id, evidence: [`${result.url}: status ${result.status}`] });
    }

    const read = await page.evaluate(`(() => {
      const n = performance.getEntriesByType("navigation")[0], m = window.__mtool ?? {};
      const meta = (name) => document.querySelector('meta[name="' + name + '" i]')?.content?.trim() ?? "";
      return {
        first: n?.responseStart, dom: n?.domContentLoadedEventEnd, load: n?.loadEventEnd, paint: m.paint ?? null, shift: m.shift ?? null, moved: m.moved ?? [],
        description: meta("description"), viewport: meta("viewport"), password: !!document.querySelector('input[type="password"]'),
        controls: {links:document.links.length, forms:document.forms.length, buttons:document.querySelectorAll('button,[role="button"],input[type="submit"]').length, fields:document.querySelectorAll('input:not([type="hidden"],[type="submit"]),select,textarea').length},
        links: [...document.querySelectorAll("a[href]")].map((a) => a.href).filter((h) => typeof h === "string"),
      };
    })()`) as { first?: number; dom?: number; load?: number; paint: number | null; shift: number | null; moved: string[]; description: string; viewport: string; password: boolean; links: string[]; controls: NonNullable<SitePage["controls"]> };
    result.controls=read.controls;
    const ms = (v: number | null | undefined) => (v ? Math.round(v) : null);
    const m = Object.assign(result.metrics, {
      first_byte_ms: ms(read.first), dom_ready_ms: ms(read.dom), load_ms: ms(read.load), largest_paint_ms: ms(read.paint),
      layout_shift: read.shift === null ? null : Math.round(read.shift * 1000) / 1000,
    });
    const sizes = await Promise.all(finished.map((r) => r.sizes().then((s) => Math.max(0, s.responseBodySize), () => 0)));
    m.bytes = sizes.reduce((a, b) => a + b, 0);

    for (const [message, count] of tally(scriptErrors)) {
      findings.add({ key: message, category: "page_error", severity: "problem", title: "A script stops with an error", impact: "Buttons, menus or forms on this page may not work.", fix: "Open the browser console on this page, follow the error to its file, and correct it.", page_id: id, evidence: [message], occurrences: count });
    }
    for (const f of new Map(failed.map((x) => [x.url, x])).values()) {
      findings.add({ key: f.url, category: "failed_request", severity: "problem", title: "A file or request on the page fails", impact: "An image, style, script or piece of data is missing for visitors.", fix: "Correct the address or restore the file.", page_id: id, evidence: [`${f.url}: ${f.reason}`] });
    }
    speed(findings, id, m, read.moved);

    const here = new URL(result.url);
    if (here.protocol === "http:" && !isLocalHost(here.hostname)) {
      findings.add({ key: "https", category: "security", severity: read.password ? "problem" : "warning", title: "The page is not protected by HTTPS", impact: read.password ? "Passwords typed here can be read by others on the network." : "Browsers mark the site as not secure.", fix: "Turn on HTTPS and redirect every http address to https.", page_id: id, evidence: [result.url] });
    }
    if (here.protocol === "https:" && insecure.size) {
      findings.add({ key: "mixed", category: "security", severity: "problem", title: "A secure page asks for insecure files", impact: "Browsers block these files, so parts of the page can be missing.", fix: "Change the addresses from http to https.", page_id: id, evidence: [...insecure], occurrences: insecure.size });
    }
    if (response && !isLocalHost(here.hostname)) {
      const headers = response.headers();
      const lc = (k: string) => headers[k.toLowerCase()] ?? "";
      if (here.protocol === "https:" && !lc("strict-transport-security")) findings.add({ key: "hsts " + id, category: "security", severity: "warning", title: "The page does not set Strict-Transport-Security (HSTS)", impact: "Browsers do not know to force HTTPS next time. A downgrade attack is easier.", fix: "Send Strict-Transport-Security: max-age=31536000; includeSubDomains.", page_id: id, evidence: [result.url] });
      if (!lc("content-security-policy") && !lc("content-security-policy-report-only")) findings.add({ key: "csp " + id, category: "security", severity: "note", title: "The page has no Content-Security-Policy", impact: "If a script is injected, the browser has no allowlist to block it (XSS containment missing).", fix: "Send Content-Security-Policy with a conservative allowlist of script-src, style-src and img-src.", page_id: id, evidence: [result.url] });
      if (!lc("x-content-type-options")) findings.add({ key: "xcto " + id, category: "security", severity: "note", title: "X-Content-Type-Options is missing", impact: "Browsers may guess file types, which can turn an upload into an executable page.", fix: "Send X-Content-Type-Options: nosniff.", page_id: id, evidence: [result.url] });
      if (lc("x-powered-by")) findings.add({ key: "xpoweredby " + id, category: "security", severity: "note", title: "X-Powered-By header leaks the server technology", impact: `"${lc("x-powered-by")}" tells attackers which exploits to try.`, fix: "Remove the X-Powered-By header in your server or reverse proxy.", page_id: id, evidence: [`X-Powered-By: ${lc("x-powered-by")}`] });
      // Cookies on the first response
      const cookies = (response.headersArray ? await response.headersArray().catch(() => [] as { name: string; value: string }[]) : []).filter((h) => h.name.toLowerCase() === "set-cookie");
      for (const c of cookies) {
        const cookieLine = c.value.split(";").map((s) => s.trim()); const name = cookieLine[0]!.split("=")[0]!;
        const flags = new Set(cookieLine.slice(1).map((f) => f.toLowerCase().split("=")[0]!));
        const missing: string[] = [];
        if (here.protocol === "https:" && !flags.has("secure")) missing.push("Secure");
        if (!flags.has("httponly")) missing.push("HttpOnly");
        if (!cookieLine.some((f) => /^samesite=/i.test(f))) missing.push("SameSite");
        if (missing.length) findings.add({ key: `cookie ${name} ${id}`, category: "security", severity: "warning", title: `Cookie "${name}" is missing ${missing.join(", ")}`, impact: `Without ${missing.join(", ")}, the cookie is more reachable from scripts or cross-site requests.`, fix: `Add ${missing.join(" + ")} to the Set-Cookie header. For a session cookie: Set-Cookie: <name>=...; Secure; HttpOnly; SameSite=Lax.`, page_id: id, evidence: [`${c.value.slice(0, 200)} at ${result.url}`] });
      }
    }
    if (!read.description) findings.add({ key: "description", category: "content", severity: "note", title: "The page has no description", impact: "Search engines choose their own text for the result.", fix: "Add a meta description of one or two sentences.", page_id: id, evidence: [result.url] });
    if (!read.viewport) findings.add({ key: "viewport", category: "mobile_layout", severity: "problem", title: "The page is not set up for phones", impact: "Phones show a small, zoomed-out desktop page.", fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page head.', page_id: id, evidence: [result.url] });

    if (!result.status || result.status < 400) await identity({ page, context: o.context, page_id: id, findings, first: id === "p1", local: isLocalHost(here.hostname), limit: o.limit ?? (() => {}) });
    await accessibility(page, id, findings);
    result.screenshots.desktop = await shoot(page, o, "desktop");
    await page.setViewportSize(MOBILE);
    await page.waitForTimeout(300);
    await overflow(page, id, findings);
    result.screenshots.mobile = await shoot(page, o, "mobile");
    return { page: result, links: read.links };
  } catch (e) {
    result.error = `Part of the check failed on this page: ${firstLine(e)}`;
    return { page: result, links: [] };
  } finally { await page.close().catch(() => {}); }
}

function tally(list: string[]) {
  const counts = new Map<string, number>();
  for (const item of list) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

async function shoot(page: Page, o: VisitOptions, kind: string): Promise<string | null> {
  const name = `${o.id}-${kind}`;
  try {
    const bounds = await page.evaluate(() => ({width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight}));
    const fullPage = bounds.width <= 2400 && bounds.height <= 10000 && bounds.width*bounds.height <= 12000000;
    await page.screenshot({ fullPage, path: join(o.folder, `${name}.png`), timeout: 10_000 }); return o.screenshotUrl(name); } catch { return null; }
}

/** Limits are the published "good" and "poor" thresholds for Core Web Vitals. */
function speed(findings: Findings, page_id: string, m: SitePage["metrics"], moved: string[]) {
  const judge = (key: string, value: number | null, good: number, poor: number, title: string, impact: string, fix: string, show: (v: number) => string, more: string[] = []) => {
    if (value === null || value <= good) return;
    findings.add({ key, category: "speed", severity: value > poor ? "problem" : "warning", title, impact, fix, page_id, evidence: [`${show(value)}. The recommended limit is ${show(good)}`, ...more] });
  };
  const seconds = (v: number) => `${(v / 1000).toFixed(1)} seconds`;
  judge("paint", m.largest_paint_ms, 2500, 4000, "The main content appears late", "Visitors wait before they see the main image or text.", "Make the largest image smaller and load it first. Remove scripts that delay the page.", seconds);
  judge("first", m.first_byte_ms, 800, 1800, "The server answers slowly", "Every visitor waits before anything appears.", "Cache the page or speed up the work that the server does for it.", seconds);
  judge("shift", m.layout_shift, 0.1, 0.25, "The page moves while it loads", "Visitors lose their place or press the wrong button.", "Give images, ads and embeds a fixed width and height.", (v) => v.toFixed(2), moved.map((h) => `moved: ${h}`));
}

async function accessibility(page: Page, page_id: string, findings: Findings) {
  await page.evaluate(await AXE);
  const results = (await page.evaluate(`axe.run(document, { resultTypes: ["violations"], runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })`)) as AxeResults;
  for (const v of results.violations) {
    findings.add({
      key: v.id, category: "accessibility", severity: v.impact === "critical" || v.impact === "serious" ? "problem" : v.impact === "moderate" ? "warning" : "note",
      title: v.help, impact: `${v.description}. People who use a keyboard, a screen reader or need strong contrast are affected.`, fix: `Guide: ${v.helpUrl}`,
      page_id, evidence: v.nodes.map((n) => `${n.target.join(" ")}: ${n.html}`), advice: v.nodes[0]?.failureSummary?.split("\n").slice(1).map((l) => l.trim()).join(". "), occurrences: v.nodes.length,
    });
  }
}

async function overflow(page: Page, page_id: string, findings: Findings) {
  const wide = (await page.evaluate(`(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width + 1) return null;
    const out = [];
    const walk = (el) => {
      for (const child of el.children) {
        const style = getComputedStyle(child), box = child.getBoundingClientRect();
        if (style.display === "none" || style.position === "fixed") continue;
        if (box.width && box.right > width + 1 && ![...child.children].some((c) => c.getBoundingClientRect().right > width + 1)) {
          out.push({ name: child.tagName.toLowerCase() + (child.id ? "#" + child.id : "") + [...child.classList].slice(0, 2).map((c) => "." + c).join(""), right: Math.round(box.right) });
        } else if (style.overflowX === "visible") walk(child);
      }
    };
    walk(document.body);
    return { page: document.documentElement.scrollWidth, width, out: out.slice(0, 5) };
  })()`)) as { page: number; width: number; out: { name: string; right: number }[] } | null;
  if (!wide) return;
  findings.add({
    key: wide.out[0]?.name ?? "page", category: "mobile_layout", severity: "problem", title: "The page is wider than a phone screen", impact: "Phone visitors must scroll sideways and can miss content.",
    fix: "Let this element shrink, for example with max-width: 100%, or let it wrap.", page_id,
    evidence: wide.out.length ? wide.out.map((e) => `${e.name} reaches ${e.right}px on a ${wide.width}px screen`) : [`The page is ${wide.page}px wide on a ${wide.width}px screen`],
  });
}
