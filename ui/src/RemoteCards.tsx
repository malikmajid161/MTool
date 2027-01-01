import {useHiddenHistory} from './HistoryControls';
import { rememberRun, useRunCard } from './RunReturn';
import { useEffect, useState } from 'react';
import type { HealthArea, HealthListItem, HealthReview } from '../../contracts/health';
import type { SiteCategory, SiteCheck, SiteCheckListItem } from '../../contracts/site';
import { post, request } from './api';
import { repository } from './RepositorySetup';
import { ResultCard, plural, type CardCheck, type LiveStep } from './ResultCard';
import type { Target } from './target';

export interface Remote { kind: 'github' | 'website'; id: string; target: string; at: string }
const ID = /^[\w-]+$/;
const SHOWN = 4;
const time = (at: string) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export async function startRemote(target: Extract<Target, { kind: 'github' | 'website' }>, pages = 10): Promise<Remote> {
  const at = new Date().toISOString();
  if (target.kind === 'github') {
    const { review_id } = await post<{ review_id: string }>('/api/health-reviews', { repository: 'https://github.com/' + target.value, allow_runs: false });
    if (typeof review_id !== 'string' || !ID.test(review_id)) throw Error('Invalid report identifier');
    rememberRun('review', review_id);
    return { kind: 'github', id: review_id, target: target.value, at };
  }
  const { site_check_id } = await post<{ site_check_id: string }>('/api/site-checks', { url: target.value, allowed: true, max_pages: pages, flows: [] });
  if (typeof site_check_id !== 'string' || !ID.test(site_check_id)) throw Error('Invalid report identifier');
  rememberRun('site', site_check_id);
  return { kind: 'website', id: site_check_id, target: target.value, at };
}

/** The newest check of each repository and website. */
export function useRemotes() {
  const [items, setItems] = useState<Remote[]>([]);
  const add = (next: Remote[]) => setItems((old) => {
    const seen = new Set<string>();
    return [...next, ...old].sort((a, b) => b.at.localeCompare(a.at)).filter((x) => { const key = x.kind + x.target.toLowerCase().replace(/\/$/, ''); return !seen.has(key) && seen.add(key); }).slice(0, SHOWN);
  });
  useEffect(() => {
    const stop = new AbortController(), get = <T,>(path: string) => request<T[]>(path, { signal: stop.signal }).then((x) => (Array.isArray(x) ? x : [])).catch(() => [] as T[]);
    void Promise.all([get<HealthListItem>('/api/health-reviews'), get<SiteCheckListItem>('/api/site-checks')]).then(([reviews, sites]) => {
      if (stop.signal.aborted) return;
      add([
        ...reviews.filter((r) => typeof r.project === 'string' && ID.test(r.review_id) && r.status !== 'error' && !!repository('https://github.com/' + r.project)).map((r): Remote => ({ kind: 'github', id: r.review_id, target: r.project, at: r.started_at })),
        ...sites.filter((s) => typeof s.url === 'string' && ID.test(s.site_check_id) && s.status !== 'error').map((s): Remote => ({ kind: 'website', id: s.site_check_id, target: s.url, at: s.started_at })),
      ]);
    });
    return () => stop.abort();
  }, []);
  const hidden = useHiddenHistory();
  return { items:items.filter(i=>!hidden.has((i.kind==='github'?'?review=':'?site=')+i.id)), add: (x: Remote) => add([x]) };
}

/** Reads a report now, after every step while it runs, and once more at its end. */
function useReport<T extends { status: string }>(path: string, valid: (x: T) => boolean) {
  const [data, setData] = useState<T>();
  const [live, setLive] = useState<LiveStep[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const stop = new AbortController(); let source: EventSource | undefined, timer: number | undefined;
    async function read() {
      window.clearTimeout(timer);
      try {
        const next = await request<T>(path, { cache: 'no-store', signal: stop.signal });
        if (stop.signal.aborted) return;
        if (!valid(next)) throw Error('This report cannot be shown.');
        setData(next); setError('');
        if (next.status !== 'running') { source?.close(); return; }
        if (!source && typeof EventSource !== 'undefined') {
          source = new EventSource(path + '/events');
          source.onmessage = (m) => { try { const e = JSON.parse(m.data); if (e.type === 'done') void read(); else if (typeof e.step === 'string' && typeof e.at === 'string') setLive((old) => (old.some((x) => x.at === e.at && x.step === e.step) ? old : [...old.slice(-199), { at: e.at, step: e.step, shot: e.shot }])); } catch { /* the report itself is read again below */ } };
        }
        timer = window.setTimeout(read, 2000);
      } catch (e) { if (!stop.signal.aborted) { setError((e as Error).message); source?.close(); } }
    }
    void read();
    return () => { stop.abort(); source?.close(); window.clearTimeout(timer); };
  }, [path]);
  return { data, live, step: live.at(-1)?.step ?? '', error };
}

const AREA: Record<HealthArea, string> = { security: 'Secrets and dangerous code', reliability: 'Hidden errors and missing time limits', database: 'Database schema and queries', structure: 'Structure', delivery: 'Delivery', documents: 'Documents', packages: 'Known weaknesses of packages', types: 'Types', lint: "The project's own rules", tests: "The project's own tests", interface: 'The page in a real browser', opinion: 'Review by a model' };
const CATEGORY: [SiteCategory, string][] = [['page_error', 'Script errors'], ['broken_link', 'Broken links'], ['failed_request', 'Failed requests'], ['accessibility', 'Accessibility'], ['mobile_layout', 'Layout on a phone'], ['speed', 'Speed'], ['security', 'Security'], ['content', 'Logo, icons and titles'], ['flow', 'Your steps']];

export function RemoteCard({ item, unfold, again }: { item: Remote; unfold: boolean; again: (x: Remote) => Promise<void> }) {
  useRunCard(item.kind === 'github' ? 'review' : 'site', item.id);
  return item.kind === 'github' ? <GitHubCard item={item} unfold={unfold} again={again} /> : <WebsiteCard item={item} unfold={unfold} again={again} />;
}
function Again({ item, again, active }: { item: Remote; again: (x: Remote) => Promise<void>; active: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <>
    <button type="button" disabled={busy || active} onClick={async () => { setBusy(true); setError(''); try { await again(item); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}>Check now</button>
    {error && <p role="alert">{error}</p>}
  </>;
}
const status = (s: string | undefined) => (s === 'running' ? 'Checking now' : s === 'error' ? 'Needs attention' : s ? 'Finished' : 'Loading');
const tone = (s: string | undefined) => (s === 'running' ? 'running' : s === 'error' ? 'error' : 'idle');

function GitHubCard({ item, unfold, again }: { item: Remote; unfold: boolean; again: (x: Remote) => Promise<void> }) {
  const { data, live, step, error } = useReport<HealthReview>('/api/health-reviews/' + item.id, (r) => r.review_id === item.id && Array.isArray(r.areas) && Array.isArray(r.problems));
  const count = (s: string) => data!.problems.filter((p) => p.severity === s).length, running = data?.status === 'running';
  const report = '?review=' + encodeURIComponent(item.id);
  const checks = (data?.areas ?? []).map((a): CardCheck => ({
    id: a.area, name: AREA[a.area] ?? a.area, state: a.status === 'not_checked' ? 'skipped' : 'clear', message: a.message,
    findings: data!.problems.filter((p) => p.area === a.area).map((p) => ({ id: p.id, severity: p.severity, title: p.title, why: p.why, fix: p.fix, place: p.place, more: p.more_places, repository:data!.project, revision:data!.revision, verification: p.verification, preview: p.preview })),
  }));
  return <ResultCard kind="github" title={item.target.split('/')[1] ?? item.target} address={'github.com/' + item.target} status={error ? 'Needs attention' : status(data?.status)} tone={error ? 'error' : tone(data?.status)}
    reason={`${time(data?.started_at ?? item.at)} · Repository review`} message={error || data?.error}
    live={live} now={running ? { step: step || data.summary || 'Starting' } : undefined}
    receipt={data?.status === 'finished' ? data.sourceReceipt : undefined}
    verification={data?.status === 'finished' ? data.verification : undefined}
    numbers={data?.status === 'finished' ? { problems: count('problem'), warnings: count('warning'), notes: count('note'), covered: data.sourceReceipt?.read.length, label: 'Files read' } : undefined}
    checks={checks} unfold={unfold} open={(id) => location.assign(report + '#finding-' + encodeURIComponent(id))}
    actions={<><a className="connected-open" href={report}>{running ? 'Open live report' : 'Open full report'}</a><Again item={item} again={again} active={running} /></>} />;
}

function WebsiteCard({ item, unfold, again }: { item: Remote; unfold: boolean; again: (x: Remote) => Promise<void> }) {
  const { data, live, step, error } = useReport<SiteCheck>('/api/site-checks/' + item.id, (c) => c.site_check_id === item.id && Array.isArray(c.findings) && Array.isArray(c.pages) && Array.isArray(c.flows) && !!c.counts);
  const running = data?.status === 'running', report = '?site=' + encodeURIComponent(item.id);
  const opened = data?.pages.filter((p) => p.status !== null) ?? [];
  // Without a page that answered, "nothing found" would be a claim nobody checked.
  const checks = data?.status === 'finished' && opened.length ? CATEGORY.filter(([c]) => c !== 'flow' || data.flows.length).map(([category, name]): CardCheck => ({
    id: category, name, state: 'clear', covered: category === 'flow' ? plural(data.flows.length, 'flow') : plural(opened.length, 'page'), message: 'Nothing was found on the pages that were opened.',
    findings: data.findings.filter((f) => f.category === category).map((f) => ({ id: f.id, severity: f.severity, title: f.title, why: f.impact, fix: f.fix, proof: `Observed in the browser, on ${plural(f.page_ids.length, 'page')}`, link: data.pages.find((p) => p.page_id === f.page_ids[0])?.url })),
  })) : [];
  const host = (() => { try { return new URL(item.target).host; } catch { return item.target; } })();
  const shots = opened.filter((p) => p.screenshots?.desktop).slice(0, 4);
  return <ResultCard kind="website" title={host} address={item.target} status={error ? 'Needs attention' : status(data?.status)} tone={error ? 'error' : tone(data?.status)}
    reason={`${time(data?.started_at ?? item.at)}. Opened in a real browser, on a desktop and a phone size`} message={error || data?.error}
    live={live} now={running ? { step: step || 'Opening the first page' } : undefined}
    numbers={data?.status === 'finished' ? { problems: data.counts.problems, warnings: data.counts.warnings, notes: data.counts.notes, covered: data.counts.pages, label: 'Pages opened' } : undefined}
    checks={checks} unfold={unfold} open={() => location.assign(report)}
    actions={<><a className="connected-open" href={report}>{running ? 'Open live report' : 'Open full report'}</a><Again item={item} again={again} active={running} /></>}>
    {shots.length > 0 && !running && <div className="connected-shots">{shots.map((p) => <a key={p.page_id} href={report}><img src={p.screenshots.desktop!} alt={'Screenshot of ' + (p.title || p.url)} loading="lazy" /><span>{p.title || p.url}</span></a>)}</div>}
  </ResultCard>;
}
