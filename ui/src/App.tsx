import {ChooseProject} from './ChooseProject';
import {bundledShop} from './bundled';
import {WatchPanel} from './WatchPanel';
import {TraceStart} from './TraceStart';
import {FindTrigger} from './InvestigationView';
import { useCallback, useState } from 'react';
import { CheckResult, verdictNames } from './CheckResult';
import { EvidenceDrawer, type Selection } from './EvidenceDrawer';
import { useWorkbench } from './useWorkbench';

import { Header } from './Header';

export function App() {
  const [watching,setWatching]=useState(false);
  const [preview,setPreview]=useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const closeDrawer = useCallback(() => {setSelection(null);setPreview(false)}, []);


  const {
    project, history, check, build, setBuild, loading, starting, issue,
    conflictId, events, streamIssue, runningId, selectedCheckId, running,
    activeStep, openCheck, initialize, startCheck, retryProgress, reloadHistory,
  } = useWorkbench(closeDrawer);

  if (project && bundledShop(project) && !selectedCheckId && !check) {
    return <div className="workbench trace desk"><Header/><main id="main"><ChooseProject/></main></div>;
  }

  return <>
    <div className="workbench trace desk" inert={selection ? true : undefined}>
      <a className="skip-link" href="#main">Skip to result</a>
      <Header/>
      <main id="main">
        <section className="project-bar" aria-label="Check controls">
          <div>
            <p className="eyebrow">Local trace</p>
            <h2>{project?.name ?? 'Local workbench'}</h2>
          </div>
          <form onSubmit={event => { event.preventDefault(); if(!preview&&!watching&&!starting&&!running&&!loading)void startCheck(); }}>
            <label>Build<select aria-label="Build" value={build} disabled={watching || starting || running || !project} onChange={event => setBuild(event.target.value)}>{build && project && !project.builds.some(item=>item.id===build) && <option value={build} disabled>Unavailable build</option>}{project?.builds.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select>
            </label>
            <button className="primary" disabled={watching || preview || starting || running || !project?.builds.some(item=>item.id===build) || loading} type="submit">{starting ? 'Starting check…' : running ? 'Check running' : 'Run check'}</button>
          </form>
        </section>
        {!loading && !preview && !check && project?.project_id && <WatchPanel key={project.project_id} projectId={project.project_id} project={project.folder || project.name} build={build} setActive={setWatching} enabled={!!build&&!preview&&!starting} refresh={reloadHistory}/>}
        {issue && <section className="connection-error" role="alert">
          <h2>{issue.status === 409 ? 'A check is already running' : issue.status === 0 ? 'Backend unavailable' : 'Request could not finish'}</h2>
          <p>{issue.message}</p>{issue.status === 0 && <p>Run <code>npm run serve</code> in the project root, then retry.</p>}{conflictId && <a href={`?check=${encodeURIComponent(conflictId)}`} onClick={event => { event.preventDefault(); void openCheck(conflictId); }}>Open running check</a>}<button onClick={() => void initialize()}>Retry</button>
        </section>}
        {runningId && runningId !== selectedCheckId && !conflictId && <p className="running-check-link">
          <a href={`?check=${encodeURIComponent(runningId)}`} onClick={event => { event.preventDefault(); void openCheck(runningId); }}>Open running check</a>{streamIssue && <button onClick={() => retryProgress()}>Retry progress</button>}</p>}
        <div className="sr-only" aria-live="polite" aria-atomic="true">{loading ? 'Loading check' : check?.status === 'running' ? activeStep ?? check.summary : check?.summary}</div>
        {loading ? <section className="empty trace-loading">
          <h1>Loading check…</h1>
        </section> : check ? <>
          <CheckResult key={check.check_id} buildLabel={project?.builds.find(item => item.id === check.build)?.label} check={check} investigation={check.status==='finished' && check.violation && <FindTrigger id={check.check_id}/>} onEvidence={(run, stage, trigger) => setSelection({ run, stage, trigger })} />
          {(check.status === 'running' || events.length > 0) && <section className="progress" aria-labelledby="progress-title">
            <div className="section-heading">
              <h2 id="progress-title">{check.status === 'running' ? 'Check in progress' : 'Check progress'}</h2>
              <p>{activeStep ?? 'Waiting for the first progress event'}</p>
            </div>{events.length > 0 && <ol>{events.map((event, index) => <li key={`${event.at}-${index}`}>
              <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString()}</time>
              <span>{event.run_id && <code>{event.run_id} · </code>}{event.step}</span>
            </li>)}</ol>}{streamIssue && <p role="status">Progress connection interrupted. Reconnecting… <button onClick={() => { retryProgress(); }}>Retry progress</button>
            </p>}</section>}
        </> : !issue && project && !watching && <TraceStart project={project} onPreview={setPreview}/>}
        <section hidden={loading || preview} id="history" className="history" aria-labelledby="history-title">
          <div className="section-heading">
            <h2 id="history-title">Check history</h2>
            <button onClick={() => { reloadHistory(); }}>Refresh history</button>
          </div><p className="muted" style={{overflowWrap:"anywhere"}}>Active project · {project?.folder || project?.name}</p>{history.length ? <ul>{history.map(item => <li key={item.check_id}>
            <a aria-current={check?.check_id === item.check_id ? 'page' : undefined} href={`?check=${encodeURIComponent(item.check_id)}`} target={watching?"_blank":undefined} rel="noopener" onClick={event => { if(watching || event.metaKey || event.ctrlKey || event.shiftKey)return; event.preventDefault(); void openCheck(item.check_id); }}>
              <span className="history-meta">
                <strong>{item.build}</strong>
                <span className={`history-state ${item.verdict?.toLowerCase().replace('_', '-') ?? 'inconclusive'}`}>{item.verdict ? verdictNames[item.verdict] : item.status}</span>
                <time dateTime={item.started_at}>{new Date(item.started_at).toLocaleString()}</time>
              </span>
              <span>{item.summary}</span>
            </a>
          </li>)}</ul> : <p className="muted">No checks yet.</p>}</section>
      </main>
      <footer hidden={loading}>Mtool <span>Observed evidence. One rule. Three runs.</span>
      </footer>
    </div>
    {selection && <EvidenceDrawer build={check?.build} selection={selection} onClose={closeDrawer} />}
  </>;
}
