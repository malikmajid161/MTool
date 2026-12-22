import { useCallback, useEffect, useState } from 'react';
import { CheckResult, verdictNames } from './CheckResult';
import { EvidenceDrawer, type Selection } from './EvidenceDrawer';
import { useWorkbench } from './useWorkbench';

type Theme = 'system' | 'light' | 'dark';

export function App() {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [theme, setTheme] = useState<Theme>(() => {
    try { const saved = localStorage.getItem('mtool-theme'); return saved === 'light' || saved === 'dark' ? saved : 'system'; } catch { return 'system'; }
  });
  const closeDrawer = useCallback(() => setSelection(null), []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = theme === 'system' ? media.matches ? 'dark' : 'light' : theme; };
    apply();
    media.addEventListener('change', apply);
    try { localStorage.setItem('mtool-theme', theme); } catch { /* Theme remains usable without storage. */ }
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  const {
    project, history, check, build, setBuild, loading, starting, issue,
    conflictId, events, streamIssue, runningId, selectedCheckId, running,
    activeStep, openCheck, initialize, startCheck, retryProgress, reloadHistory,
  } = useWorkbench(closeDrawer);

  return <>
    <div className="workbench" inert={selection ? true : undefined}>
      <a className="skip-link" href="#main">Skip to result</a>
      <header className="topbar">
        <a className="brand" href="/" onClick={event => { event.preventDefault(); void initialize(); }}>Mtool<span>Workbench</span>
        </a>
        <label className="theme-control">Theme<select value={theme} onChange={event => setTheme(event.target.value as Theme)}>
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
        </label>
      </header>
      <main id="main">
        <section className="project-bar" aria-label="Check controls">
          <div>
            <p className="eyebrow">Paired-run check</p>
            <h2>{project?.name ?? 'Local workbench'}</h2>
          </div>
          <form onSubmit={event => { event.preventDefault(); void startCheck(); }}>
            <label>Build<select aria-label="Build" value={build} disabled={starting || running || !project} onChange={event => setBuild(event.target.value)}>{project?.builds.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select>
            </label>
            <button className="primary" disabled={starting || running || !build || loading} type="submit">{starting ? 'Starting check…' : running ? 'Check running' : 'Run check'}</button>
          </form>
        </section>
        {issue && <section className="connection-error" role="alert">
          <h2>{issue.status === 409 ? 'A check is already running' : issue.status === 0 ? 'Backend unavailable' : 'Request could not finish'}</h2>
          <p>{issue.message}</p>{issue.status === 0 && <p>Run <code>npm run serve</code> in the project root, then retry.</p>}{conflictId && <a href={`?check=${encodeURIComponent(conflictId)}`} onClick={event => { event.preventDefault(); void openCheck(conflictId); }}>Open running check</a>}<button onClick={() => void initialize()}>Retry</button>
        </section>}
        {runningId && runningId !== selectedCheckId && !conflictId && <p className="running-check-link">
          <a href={`?check=${encodeURIComponent(runningId)}`} onClick={event => { event.preventDefault(); void openCheck(runningId); }}>Open running check</a>{streamIssue && <button onClick={() => retryProgress()}>Retry progress</button>}</p>}
        <div className="sr-only" aria-live="polite" aria-atomic="true">{loading ? 'Loading check' : check?.status === 'running' ? activeStep ?? check.summary : check?.summary}</div>
        {loading ? <section className="empty">
          <h1>Loading check…</h1>
        </section> : check ? <>
          <CheckResult check={check} onEvidence={(run, stage, trigger) => setSelection({ run, stage, trigger })} />
          {(check.status === 'running' || events.length > 0) && <section className="progress" aria-labelledby="progress-title">
            <div className="section-heading">
              <h2 id="progress-title">{check.status === 'running' ? 'Check in progress' : 'Check progress'}</h2>
              <p>{activeStep ?? 'Waiting for the first progress event'}</p>
            </div>{events.length > 0 && <ol>{events.map((event, index) => <li key={`${event.at}-${index}`}>
              <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString()}</time>
              <span>{event.run_id && <code>{event.run_id} · </code>}{event.step}</span>
            </li>)}</ol>}{streamIssue && <p role="status">Progress connection interrupted. Reconnecting… <button onClick={() => { retryProgress(); }}>Retry progress</button>
            </p>}</section>}
        </> : !issue && <section className="empty">
          <p className="eyebrow">Ready when you are</p>
          <h1>Where does the rule first break?</h1>
          <p>A check compares two working runs and one changed input, tracing the evidence from Browser to API to Database.</p>
          <button className="primary" disabled={!build || starting} onClick={() => void startCheck()}>Run check</button>{project && <p className="rule">
            <span>Rule</span> {project.rule.statement}</p>}</section>}
        <section className="history" aria-labelledby="history-title">
          <div className="section-heading">
            <h2 id="history-title">Check history</h2>
            <button onClick={() => { reloadHistory(); }}>Refresh history</button>
          </div>{history.length ? <ul>{history.map(item => <li key={item.check_id}>
            <a aria-current={check?.check_id === item.check_id ? 'page' : undefined} href={`?check=${encodeURIComponent(item.check_id)}`} onClick={event => { event.preventDefault(); void openCheck(item.check_id); }}>
              <span className="history-meta">
                <strong>{item.build}</strong>
                <span className={`history-state ${item.verdict?.toLowerCase().replace('_', '-') ?? 'inconclusive'}`}>{item.verdict ? verdictNames[item.verdict] : item.status}</span>
                <time dateTime={item.started_at}>{new Date(item.started_at).toLocaleString()}</time>
              </span>
              <span>{item.summary}</span>
            </a>
          </li>)}</ul> : <p className="muted">No checks yet.</p>}</section>
      </main>
      <footer>Mtool <span>Observed evidence. One rule. Three runs.</span>
      </footer>
    </div>
    {selection && <EvidenceDrawer selection={selection} onClose={closeDrawer} />}
  </>;
}
