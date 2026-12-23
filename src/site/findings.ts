import type { SiteCategory, SiteFinding, SiteSeverity } from "../../contracts/site.ts";

const RANK: Record<SiteSeverity, number> = { problem: 0, warning: 1, note: 2 };
const MAX_EVIDENCE = 10;

export interface NewFinding {
  /** Same key on another page means the same cause. */
  key: string;
  category: SiteCategory;
  severity: SiteSeverity;
  title: string;
  impact: string;
  fix: string;
  page_id: string;
  evidence: string[];
  occurrences?: number;
  /** What the checking tool says about the first element. */
  advice?: string | undefined;
}

export const shorten = (text: string, max = 300) => { const t = text.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

export class Findings {
  #map = new Map<string, SiteFinding>();

  add(f: NewFinding) {
    const key = `${f.category}/${f.key}`;
    let found = this.#map.get(key);
    if (!found) {
      found = { id: `f${this.#map.size + 1}`, category: f.category, severity: f.severity, title: f.title, impact: f.impact, fix: f.advice ? `${shorten(f.advice)}. ${f.fix}` : f.fix, page_ids: [], evidence: [], occurrences: 0 };
      this.#map.set(key, found);
    }
    if (RANK[f.severity] < RANK[found.severity]) found.severity = f.severity;
    if (!found.page_ids.includes(f.page_id)) found.page_ids.push(f.page_id);
    found.occurrences += f.occurrences ?? 1;
    for (const text of f.evidence) if (found.evidence.length < MAX_EVIDENCE) found.evidence.push({ page_id: f.page_id, text: shorten(text) });
  }

  list(): SiteFinding[] {
    return [...this.#map.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.page_ids.length - a.page_ids.length || b.occurrences - a.occurrences);
  }
}
