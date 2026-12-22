import type { NewSiteCheck, SiteFlow, SiteStep } from "../../contracts/site.ts";
import { RequestError } from "../errors.ts";

export type SiteRequest = Required<NewSiteCheck>;
const ACTIONS = ["goto", "fill", "click", "expect_text"];
const bareHost = (host: string) => host.replace(/^www\./, "");

export function parseAddress(text: unknown): URL {
  const invalid = (why: string) => new RequestError(400, "invalid_url", why);
  if (typeof text !== "string" || !text.trim() || text.length > 2000) throw invalid("Enter the address of a website");
  const address = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text.trim()) ? text.trim() : `${/^(localhost|127\.)/i.test(text.trim()) ? "http" : "https"}://${text.trim()}`;
  let url: URL;
  try { url = new URL(address); } catch { throw invalid("This is not a valid website address"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw invalid("Only http and https addresses can be checked");
  if (url.username || url.password) throw invalid("Remove the user name and password from the address");
  url.hash = "";
  return url;
}

function parseFlow(input: unknown, site: URL): SiteFlow {
  const invalid = (why: string) => new RequestError(400, "invalid_flow", why);
  const flow = input as Partial<SiteFlow> | null;
  if (typeof flow?.name !== "string" || !flow.name.trim() || flow.name.length > 100) throw invalid("Every flow needs a name of up to 100 characters");
  if (!Array.isArray(flow.steps) || !flow.steps.length || flow.steps.length > 50) throw invalid(`Flow "${flow.name}" needs 1 to 50 steps`);
  const steps = flow.steps.map((raw: unknown, i): SiteStep => {
    const step = raw as Partial<SiteStep> | null;
    const at = `Flow "${flow.name}", step ${i + 1}`;
    if (!ACTIONS.includes(step?.action as string)) throw invalid(`${at}: choose goto, fill, click or expect_text`);
    if (typeof step?.target !== "string" || !step.target.trim() || step.target.length > 2000) throw invalid(`${at}: the target is missing`);
    if (step.action === "fill" && typeof step.value !== "string") throw invalid(`${at}: the value is missing`);
    if (step.action === "goto") {
      let to: URL;
      try { to = new URL(step.target, site); } catch { throw invalid(`${at}: the address is not valid`); }
      if (!/^https?:$/.test(to.protocol) || bareHost(to.host) !== bareHost(site.host)) throw invalid(`${at}: the address must be on ${site.host}`);
    }
    return { action: step.action!, target: step.target.trim(), ...(step.action === "fill" && { value: step.value!, secret: step.secret === true }) };
  });
  return { name: flow.name.trim(), steps };
}

export function parseSiteRequest(input: unknown): SiteRequest {
  const body = (input ?? {}) as Record<string, unknown>;
  const url = parseAddress(body.url);
  if (body.allowed !== true) throw new RequestError(400, "not_allowed", "Confirm that you own this site or have permission to test it");
  const pages = body.max_pages ?? 10;
  if (typeof pages !== "number" || !Number.isInteger(pages) || pages < 1 || pages > 50) throw new RequestError(400, "invalid_url", "The number of pages must be a whole number from 1 to 50");
  const flows = body.flows ?? [];
  if (!Array.isArray(flows) || flows.length > 10) throw new RequestError(400, "invalid_flow", "Send up to 10 flows");
  return { url: url.href, allowed: true, max_pages: pages, flows: flows.map((f) => parseFlow(f, url)) };
}
