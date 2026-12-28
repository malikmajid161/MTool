import type { NewSiteCheck, SiteCheck } from '../../contracts/site';

function parseAddress(text: string, base?: URL) {
  if (!text.trim() || text.length > 2000) return;
  try {
    const value = text.trim();
    const url = base
      ? new URL(value, base)
      : new URL(
          /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value)
            ? value
            : (/^(localhost|127\.)/i.test(value) ? 'http://' : 'https://') + value,
        );
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
    return url;
  } catch {
    return;
  }
}
export function validateRequest(request: NewSiteCheck) {
  const site = parseAddress(request.url);
  if (!site) return 'Enter an HTTP or HTTPS website address without a username or password.';
  const host = (url: URL) => url.host.replace(/^www\./, '');
  for (const [i, flow] of (request.flows ?? []).entries()) {
    if (!flow.name.trim() || flow.name.length > 100)
      return 'Enter a name of up to 100 characters for flow ' + (i + 1) + '.';
    for (const [j, step] of flow.steps.entries()) {
      const where = 'Flow ' + (i + 1) + ', step ' + (j + 1);
      if (!step.target.trim() || step.target.length > 2000)
        return where + ' needs a target of up to 2,000 characters.';
      if (step.action === 'goto') {
        const url = parseAddress(step.target, site);
        if (!url || host(url) !== host(site))
          return where + ' needs a path or address on the same site without credentials.';
      }
    }
  }
  return '';
}

const string = (v: unknown) => typeof v === 'string';
const nullable = (v: unknown) => v === null || string(v);
const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
const list = <T>(items: T[], valid: (entry: T) => boolean) =>
  Array.isArray(items) && items.every((item) => item != null && valid(item));

export function validReport(c: SiteCheck, id: string) {
  return (
    c?.schema_version === 1 &&
    c.site_check_id === id &&
    ['running', 'finished', 'error'].includes(c.status) &&
    string(c.url) &&
    string(c.summary) &&
    nullable(c.error) &&
    !!c.counts &&
    [c.counts.pages, c.counts.problems, c.counts.warnings, c.counts.notes].every(count) &&
    list(c.limits, string) &&
    list(
      c.pages,
      (p) =>
        [p.page_id, p.url, p.title].every(string) &&
        nullable(p.error) &&
        (p.status === null || count(p.status)) &&
        !!p.metrics &&
        count(p.metrics.requests) &&
        count(p.metrics.bytes) &&
        Object.values(p.metrics).every((v) => v === null || Number.isFinite(v)) &&
        nullable(p.screenshots?.desktop) &&
        nullable(p.screenshots?.mobile) &&
        (p.interactions === undefined || list(p.interactions, row =>
          string(row.label) && string(row.detail) &&
          ['observed','skipped','problem'].includes(row.state) &&
          (row.shot === undefined || string(row.shot)))),
    ) &&
    list(
      c.findings,
      (f) =>
        [f.id, f.title, f.impact, f.fix, f.category].every(string) &&
        count(f.occurrences) &&
        ['problem', 'warning', 'note'].includes(f.severity) &&
        list(f.page_ids, string) &&
        list(f.evidence, (e) => string(e.page_id) && string(e.text)),
    ) &&
    list(
      c.flows,
      (f) =>
        string(f.name) &&
        nullable(f.screenshot) &&
        ['passed', 'failed'].includes(f.outcome) &&
        list(
          f.steps,
          (s) =>
            string(s.label) &&
            string(s.message) &&
            ['passed', 'failed', 'not_run'].includes(s.outcome) &&
            Number.isFinite(s.duration_ms),
        ),
    )
  );
}
