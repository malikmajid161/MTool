import { useCallback, useEffect, useRef, useState } from 'react';
import type { Check, CheckListItem, ProgressEvent, Project } from '../../contracts/evidence';
import { ApiFailure, request } from './api';
import { CheckResult } from './CheckResult';
import { EvidenceDrawer, type Selection } from './EvidenceDrawer';

type Theme = 'system' | 'light' | 'dark';
const currentId = () => new URLSearchParams(window.location.search).get('check');

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [history, setHistory] = useState<CheckListItem[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [build, setBuild] = useState('');
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [issue, setIssue] = useState<ApiFailure | null>(null);
  const [conflictId, setConflictId] = useState<string | null>(null);
  const [events, setEvents] = useState<ProgressEvent[]>([]);
  const [streamIssue, setStreamIssue] = useState(false);
  const [connection, setConnection] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [theme, setTheme] = useState<Theme>(() => {
    try { const saved = localStorage.getItem('mtool-theme'); return saved === 'light' || saved === 'dark' ? saved : 'system'; } catch { return 'system'; }
  });
  const generation = useRef(0);
  const closeDrawer = useCallback(() => setSelection(null), []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = theme === 'system' ? media.matches ? 'dark' : 'light' : theme; };
    apply();
    media.addEventListener('change', apply);
    try { localStorage.setItem('mtool-theme', theme); } catch { /* Theme remains usable without storage. */ }
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  const refreshHistory = useCallback(async () => {
    const list = await request<CheckListItem[]>('/api/checks');
    setHistory(list);
    return list;
  }, []);

  const openCheck = useCallback(async (id: string, updateUrl = true) => {
    const token = ++generation.current;
    setLoading(true); setIssue(null); setSelection(null); setConflictId(null); setEvents([]); setStreamIssue(false); setCheck(null);
    if (updateUrl) window.history.pushState(null, '', `?check=${encodeURIComponent(id)}`);
    try {
      const result = await request<Check>(`/api/checks/${encodeURIComponent(id)}`);
      if (token === generation.current) setCheck(result);
    } catch (error) { if (token === generation.current) setIssue(toFailure(error)); }
    finally { if (token === generation.current) setLoading(false); }
  }, []);

  const initialize = useCallback(async () => {
    setLoading(true); setIssue(null);
    try {
      const [nextProject, list] = await Promise.all([request<Project>('/api/project'), refreshHistory()]);
      setProject(nextProject); setBuild(previous => previous || nextProject.builds[0]?.id || '');
      const id = currentId() ?? list[0]?.check_id;
      if (id) {
        if (!currentId()) window.history.replaceState(null, '', `?check=${encodeURIComponent(id)}`);
        await openCheck(id, false);
      } else { setCheck(null); setLoading(false); }
    } catch (error) { setIssue(toFailure(error)); setLoading(false); }
  }, [refreshHistory, openCheck]);

  useEffect(() => { void initialize(); }, [initialize]);
  useEffect(() => {
    const onPop = () => { const id = currentId(); if (id) void openCheck(id, false); else void initialize(); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [openCheck, initialize]);

  const checkId = check?.check_id;
  const checkStatus = check?.status;
  useEffect(() => {
    if (!checkId || checkStatus !== 'running') return;
    let active = true;
    const seen = new Set<string>();
    const source = new EventSource(`/api/checks/${encodeURIComponent(checkId)}/events`);
    const refresh = async () => {
      try {
        const result = await request<Check>(`/api/checks/${encodeURIComponent(checkId)}`);
        if (active) { setCheck(result); await refreshHistory(); }
      } catch (error) { if (active) setIssue(toFailure(error)); }
    };
    source.onmessage = event => {
      let next: ProgressEvent;
      try { next = JSON.parse(event.data) as ProgressEvent; } catch { setStreamIssue(true); return; }
      const key = `${next.at}-${next.run_id}-${next.step}`;
      setStreamIssue(false);
      if (!seen.has(key)) {
        seen.add(key);
        setEvents(previous => previous.some(item => `${item.at}-${item.run_id}-${item.step}` === key) ? previous : [...previous, next]);
      }
      if (next.type === 'done') { source.close(); void refresh(); }
    };
    source.onerror = () => { if (active) { setStreamIssue(true); void refresh(); } };
    return () => { active = false; source.close(); };
  }, [checkId, checkStatus, connection, refreshHistory]);

  async function startCheck() {
    setStarting(true); setIssue(null); setConflictId(null);
    try {
      const result = await request<{ check_id: string }>('/api/checks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ build }) });
      await openCheck(result.check_id);
      await refreshHistory();
    } catch (error) {
      const failure = toFailure(error);
      setIssue(failure);
      if (failure.status === 409) {
        try { const list = await refreshHistory(); setConflictId(list.find(item => item.status === 'running')?.check_id ?? null); }
        catch { /* Keep the original backend conflict message visible. */ }
      }
    } finally { setStarting(false); }
  }

  const running = check?.status === 'running' || history.some(item => item.status === 'running');
  const activeStep = events.at(-1)?.step;
  return <>
    <div className="workbench" inert={selection ? true : undefined}>
      <a className="skip-link" href="#main">Skip to result</a>
      <header className="topbar"><a className="brand" href="/" onClick={event => { event.preventDefault(); void initialize(); }}>Mtool<span>Workbench</span></a><label className="theme-control">Theme<select value={theme} onChange={event => setTheme(event.target.value as Theme)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label></header>
      <main id="main">
        <section className="project-bar" aria-label="Check controls"><div><p className="eyebrow">Paired-run check</p><h2>{project?.name ?? 'Local workbench'}</h2></div><form onSubmit={event => { event.preventDefault(); void startCheck(); }}><label>Build<select aria-label="Build" value={build} disabled={starting || running || !project} onChange={event => setBuild(event.target.value)}>{project?.builds.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label><button className="primary" disabled={starting || running || !build || loading} type="submit">{starting ? 'Starting check…' : running ? 'Check running' : 'Run check'}</button></form></section>
        {issue && <section className="connection-error" role="alert"><h2>{issue.status === 409 ? 'A check is already running' : issue.status === 0 ? 'Backend unavailable' : 'Request could not finish'}</h2><p>{issue.message}</p>{issue.status === 0 && <p>Run <code>npm run serve</code> in the project root, then retry.</p>}{conflictId && <a href={`?check=${encodeURIComponent(conflictId)}`} onClick={event => { event.preventDefault(); void openCheck(conflictId); }}>Open running check</a>}<button onClick={() => void initialize()}>Retry</button></section>}
        <div className="sr-only" aria-live="polite" aria-atomic="true">{loading ? 'Loading check' : check?.status === 'running' ? activeStep ?? check.summary : check?.summary}</div>
        {loading ? <section className="empty"><h1>Loading check…</h1></section> : check ? <>
          <CheckResult check={check} onEvidence={(run, stage, trigger) => setSelection({ run, stage, trigger })} />
          {(check.status === 'running' || events.length > 0) && <section className="progress" aria-labelledby="progress-title"><div className="section-heading"><h2 id="progress-title">{check.status === 'running' ? 'Check in progress' : 'Check progress'}</h2><p>{activeStep ?? 'Waiting for the first progress event'}</p></div>{events.length > 0 && <ol>{events.map((event, index) => <li key={`${event.at}-${index}`}><time dateTime={event.at}>{new Date(event.at).toLocaleTimeString()}</time><span>{event.run_id && <code>{event.run_id} · </code>}{event.step}</span></li>)}</ol>}{streamIssue && <p role="status">Progress connection interrupted. Reconnecting… <button onClick={() => { setConnection(value => value + 1); }}>Retry progress</button></p>}</section>}
        </> : !issue && <section className="empty"><p className="eyebrow">Ready when you are</p><h1>Where does the rule first break?</h1><p>A check compares two working runs and one changed input, tracing the evidence from Browser to API to Database.</p><button className="primary" disabled={!build || starting} onClick={() => void startCheck()}>Run check</button>{project && <p className="rule"><span>Rule</span> {project.rule.statement}</p>}</section>}
        <section className="history" aria-labelledby="history-title"><div className="section-heading"><h2 id="history-title">Check history</h2><button onClick={() => { void refreshHistory().catch(error => setIssue(toFailure(error))); }}>Refresh history</button></div>{history.length ? <ul>{history.map(item => <li key={item.check_id}><a aria-current={check?.check_id === item.check_id ? 'page' : undefined} href={`?check=${encodeURIComponent(item.check_id)}`} onClick={event => { event.preventDefault(); void openCheck(item.check_id); }}><span className="history-meta"><strong>{item.build}</strong><span className={`history-state ${item.verdict?.toLowerCase().replace('_', '-') ?? 'inconclusive'}`}>{item.verdict?.replace('_', ' ') ?? item.status}</span><time dateTime={item.started_at}>{new Date(item.started_at).toLocaleString()}</time></span><span>{item.summary}</span></a></li>)}</ul> : <p className="muted">No checks yet.</p>}</section>
      </main>
      <footer>Mtool <span>Observed evidence. One rule. Three runs.</span></footer>
    </div>
    {selection && <EvidenceDrawer selection={selection} onClose={closeDrawer} />}
  </>;
}

function toFailure(error: unknown) { return error instanceof ApiFailure ? error : new ApiFailure(error instanceof Error ? error.message : 'The request could not finish. Retry the check.'); }
