import type { SiteCheck, SiteFinding } from "../../contracts/site.ts";
import { locateMarkup, ownFile, placeAt, search, type SourceFile } from "./source.ts";
import type { AreaReport, Found } from "./tools.ts";

/** A finding seen in the browser becomes a problem at a line of the code, when the element can be recognised there. */
function locate(f: SiteFinding, files: SourceFile[], root: string) {
  if (f.category === "content" || (f.category === "mobile_layout" && /not set up/.test(f.title))) {
    const page = files.find((x) => /(^|\/)index\.html$/.test(x.file) && !/^(samples|demo-shop)\//.test(x.file)) ?? files.find((x) => /(layout|_document|_app)\.[jt]sx$/.test(x.file));
    const line = page ? page.lines.findIndex((l) => /<head|<title/i.test(l)) : -1;
    return page && line >= 0 ? [placeAt(files, page.file, line + 1)!] : [];
  }
  const places = f.evidence.flatMap(({ text }) => {
    if (f.category === "page_error") { const m = /([^\s(]+):(\d+):\d+/.exec(text); const file = m && ownFile(root, root, m[1]!); return file ? [placeAt(files, file, Number(m[2]))] : []; }
    if (f.category === "broken_link" || f.category === "failed_request") {
      const path = /^https?:\/\/[^/]+(\/[^\s?#]+)/.exec(text)?.[1];
      return path && path.length > 2 ? search(files, new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).slice(0, 1) : [];
    }
    const html = /<[a-z][\s\S]*/i.exec(text)?.[0];
    return html ? [locateMarkup(files, html)] : [];
  }).filter((p) => p !== null);
  return [...new Map(places.map((p) => [`${p.file}:${p.line}`, p])).values()];
}

export function interfaceReport(check: SiteCheck | null, reason: string, files: SourceFile[], root: string): AreaReport {
  if (!check || check.status !== "finished") return { problems: [], result: { area: "interface", status: "not_checked", message: check?.error ?? reason } };
  const problems = check.findings.map((f): Found => {
    const [place, ...more] = locate(f, files, root);
    const flow = f.category === "flow" ? check.flows.find((x) => f.title.includes(`"${x.name}"`)) : undefined;
    const wanted = flow && /named "(.+?)"/.exec(flow.steps.find((s) => s.outcome === "failed")?.message ?? "")?.[1];
    return {
      area: "interface", severity: f.severity, title: f.title, why: `${f.impact} Seen ${f.occurrences === 1 ? "once" : `${f.occurrences} times`} on ${f.page_ids.length} of ${check.counts.pages} pages.`,
      fix: wanted && !search(files, new RegExp(wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")).length ? `No source file contains "${wanted}". The feature is missing, so build this step first.` : f.fix,
      place: place ?? null, more_places: more.map(({ file, line }) => ({ file, line })), evidence: f.evidence.map((e) => e.text).slice(0, 5),
    };
  });
  const serious = problems.filter((p) => p.severity !== "note").length;
  return { problems, result: { area: "interface", status: serious ? "problems" : "good", message: `${check.counts.pages} page${check.counts.pages === 1 ? "" : "s"} opened in a browser, ${problems.length ? `${problems.length} finding${problems.length === 1 ? "" : "s"}` : "no findings"}` } };
}
