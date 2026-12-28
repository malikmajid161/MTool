/**
 * Live watch. Opens a running page in a real browser and streams what happens as it happens — console
 * errors, uncaught script errors, failed requests and 4xx/5xx responses — so the user can watch their
 * app run and see every problem the moment it appears, instead of waiting for a one-shot report.
 *
 * This only looks: it navigates and listens. It changes nothing, so it needs no copy and no approval.
 */
import { openBrowser } from "../capture.ts";
import { isLocalHost } from "../site/visit.ts";
import { redact } from "./redact.ts";

export interface WatchEvent {
  at: string;
  kind: "console" | "script-error" | "failed-request" | "bad-response" | "navigated" | "started" | "stopped" | "error" | "document" | "dom-ready" | "loaded" | "heartbeat";
  /** What to show the user. */
  message: string;
  /** For a request/response, the URL; for a console/error, the source location if known. */
  where?: string;
}

/**
 * Watches `url` until `signal` aborts, calling `onEvent` for each thing that happens.
 * Returns a summary count of what was seen. Only localhost/dev URLs are allowed, so a watch can never
 * reach out to a stranger's site.
 */
export async function watchPage(url: string, onEvent: (e: WatchEvent) => void, signal: AbortSignal): Promise<{ consoleErrors: number; scriptErrors: number; failedRequests: number; badResponses: number }> {
  let host: string;
  try { host = new URL(url).hostname; } catch { throw new Error("That is not a valid URL"); }
  if (!isLocalHost(host)) throw new Error("Live watch only opens a local address (localhost or a dev server), so it cannot reach another person's site");
  const counts = { consoleErrors: 0, scriptErrors: 0, failedRequests: 0, badResponses: 0 };
  // Redact secrets and URL passwords before anything is streamed — a page's console or a request URL can carry them.
  const emit = (kind: WatchEvent["kind"], message: string, where?: string) => onEvent({ at: new Date().toISOString(), kind, message: redact(message), ...(where ? { where: redact(where) } : {}) });
  const browser = await openBrowser();
  if (signal.aborted) { await browser.close(); return counts; }
  const pulse = setInterval(() => emit("heartbeat", "Watcher connected"), 5000);
  const onAbort = () => browser.close().catch(() => {});
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.on("console", (m) => { if (m.type() === "error") { counts.consoleErrors++; emit("console", m.text().slice(0, 500), m.location().url ? `${m.location().url}:${m.location().lineNumber}` : undefined); } });
    page.on("pageerror", (e) => { counts.scriptErrors++; emit("script-error", `${e.name}: ${e.message}`.slice(0, 500), /\((.+?:\d+:\d+)\)/.exec(e.stack ?? "")?.[1]); });
    page.on("requestfailed", (r) => { const why = r.failure()?.errorText ?? "failed"; if (why !== "net::ERR_ABORTED") { counts.failedRequests++; emit("failed-request", why, r.url().slice(0, 300)); } });
    page.on("response", (r) => {
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame())
        emit("document", `HTTP ${r.status()}`, r.url().slice(0,300));
      if (r.status() >= 400) { counts.badResponses++; emit("bad-response", `status ${r.status()}`, r.url().slice(0, 300)); }
    });
    page.on("domcontentloaded", () => emit("dom-ready", "Browser parsed the document"));
    page.on("load", () => emit("loaded", "Page load event received"));
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) emit("navigated", f.url().slice(0, 300)); });
    emit("started", `Watching ${url}`);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch((e: Error) => emit("error", `Could not open the page: ${e.message.split("\n")[0]}`));
    // Stay open and keep reporting until the caller stops the watch.
    await new Promise<void>((done) => { if (signal.aborted) return done(); signal.addEventListener("abort", () => done(), { once: true }); });
  } finally {
    clearInterval(pulse);
    signal.removeEventListener("abort", onAbort);
    emit("stopped", `Stopped watching ${url}. Saw ${counts.scriptErrors} script errors, ${counts.consoleErrors} console errors, ${counts.failedRequests + counts.badResponses} request problems.`);
    await browser.close().catch(() => {});
  }
  return counts;
}
