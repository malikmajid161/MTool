import {ThemeGuide, themeStorageFailure} from './ThemeGuide';
import {useHiddenHistory} from './HistoryControls';
import { RequestHelp, failedRequest, manualReason, type StepInfo } from './RequestHelp';
import { useEffect, useState } from 'react';
import type { ExaminedProblem } from '../../contracts/examination';
import type { HealthProblem } from '../../contracts/health';
import { request } from './api';
import { Location } from './ReportDetails';
import { SourceCheck } from './Verification';
import { planFor } from './FileHelp';
import { ReportPicker, useReports, type SavedReport } from './SourceReports';

type Details = {runs?:boolean; steps?:StepInfo[]; review_id?: string; examination_id?: string; revision?: string; problems: HealthProblem[]};
export function InvestigationDesk() {
  const [refresh, retry] = useState(0);
  const {rows, error} = useReports(refresh);
  const [choice, choose] = useState(new URLSearchParams(location.search).get('source'));
  const hidden = useHiddenHistory();
  const reports = rows?.filter(r => r.status === 'finished' && (!hidden.has(r.href) || r.href===choice));
  const selected = reports?.find(r => r.href === choice) ?? reports?.[0];
  return <>
    {error && <p role="alert">{error} <button onClick={() => retry(n=>n+1)}>Retry</button></p>}
    {!rows ? <p role="status">Loading reports…</p> : selected && reports ? <>
      <div className="source-bar">
        <ReportPicker rows={reports} selected={selected} onPick={choose}/>
        <a href={selected.href}>Full report ↗</a>
      </div>
      <p className="source-note">{selected.target}</p>
      <Evidence key={selected.href} report={selected}/>
    </> : !error && <section className="pane">
      <h2>Start with a folder or GitHub link</h2>
      <p>Check the source, then select a finding here to see the affected lines and how to fix it.</p>
      <a href="?projects">Check a project →</a>
    </section>}
  </>;
}

function Evidence({report}: {report: SavedReport}) {
  const [data, set] = useState<Details>();
  const [error, fail] = useState(false);
  const [filter, search] = useState('');
  const [id, focus] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    const folder = report.kind === 'Folder';
    fail(false);
    request<Details>((folder ? '/api/examinations/' : '/api/health-reviews/') + report.id, {signal: stop.signal})
      .then(d => {
        if ((folder ? d.examination_id : d.review_id) !== report.id || !Array.isArray(d.problems) ||
          !d.problems.every(p => p && typeof p.id === 'string' && /^[\w-]+$/.test(p.id) &&
            [p.title,p.why,p.fix,p.severity].every(s=>typeof s==='string') &&
            (!p.evidence || (Array.isArray(p.evidence) && p.evidence.every(s=>typeof s==='string'))) &&
            (!p.more_places || (Array.isArray(p.more_places) && p.more_places.every(l=>typeof l?.file==='string' && Number.isSafeInteger(l.line)))) &&
            (!p.place || (typeof p.place.file==='string' && Number.isSafeInteger(p.place.line) && Number.isSafeInteger(p.place.first_line) && Array.isArray(p.place.lines) && p.place.lines.every(s=>typeof s==='string'))))) throw Error();
        if (!stop.signal.aborted) set(d);
      }).catch(() => { if (!stop.signal.aborted) fail(true); });
    return () => stop.abort();
  }, [report, attempt]);
  if (error) return <p role="alert">Cannot read this report. <button onClick={()=>retry(n=>n+1)}>Retry</button></p>;
  if (!data) return <p role="status">Reading findings…</p>;
  if (!data.problems.length) return <p>No findings recorded. <a href={report.href}>Review what was checked</a></p>;
  const matches = data.problems.filter(p=>[p.title,p.area,p.place?.file,p.severity,...(p.more_places??[]).map(l=>l.file)]
    .join(' ').toLowerCase().includes(filter.trim().toLowerCase()));
  const item = matches.find(p=>p.id===id) ?? matches[0];
  const place = item?.place;
  return <div className="evidence-desk">
    <section className="source-panel">
      <h2>Findings · {matches.length}</h2>
      <input type="search" placeholder="Search by issue or file" aria-label="Search findings" value={filter} onChange={e=>search(e.target.value)}/>
      <div className="issue-choices">{matches.map(p=><button key={p.id} aria-pressed={item===p} onClick={()=>{
        focus(p.id);
        if (window.matchMedia?.('(max-width: 760px)').matches) document.getElementById('issue-detail')?.scrollIntoView({block:'start'});
      }}>
        <span>{p.severity} · {p.place ? p.place.file+':'+p.place.line : p.area}</span>
        {p.title}
      </button>)}</div>
      {!item && <p>No matches. <button onClick={()=>search('')}>Clear search</button></p>}
    </section>
    {item && <article className="source-panel issue-detail" id="issue-detail" aria-live="polite" key={item.id}>
      <div className="source-step">1 · What happened</div>
      <h2>{item.title}</h2><p>{item.why}</p>
      <div className="source-step">2 · Evidence</div>
      <SourceCheck check={item.verification}/>
      {place && <>
        <Location folder={report.target} revision={data.revision} file={place.file} line={place.line}/>
        {!!place.lines.length && <pre>{place.lines.map((line,i)=><span key={i} data-current={place.first_line+i===place.line}>{place.first_line+i}  {line}</span>)}</pre>}
      </>}
      {item.more_places?.map((l,i)=><div key={i}><Location folder={report.target} revision={data.revision} file={l.file} line={l.line}/></div>)}
      {!!item.evidence?.length && <details><summary>Supporting evidence</summary><pre>{item.evidence.join('\n')}</pre></details>}
      {!place && !item.evidence?.length && !item.verification && <p>No source location recorded.</p>}
      <div className="source-step">3 · Next step</div>
      {item.preview?.status!=='ready' && themeStorageFailure(item) && item.verification?.verdict!=='false-alarm' && !planFor(item as ExaminedProblem) ? <ThemeGuide item={item}/> :
        failedRequest(item) && item.verification?.verdict!=='false-alarm' && !planFor(item as ExaminedProblem) ? <RequestHelp examination={data.runs?data.examination_id:undefined} item={item} steps={data.steps}/> : item.verification?.verdict==='false-alarm' ? <p>Review the reason above before making any changes.</p> : <>
        <strong>{item.preview?.status==='ready' || planFor(item as ExaminedProblem) ? 'Review the tested fix' : 'Manual change'}</strong>
        <p>{item.fix}</p>
        {item.preview?.status!=='ready' && !planFor(item as ExaminedProblem) && <p>{manualReason(item)}</p>}
      </>}
      <div className="source-bar"><a className="source-action" href={report.href+'#finding-'+item.id}>Open finding</a>
        <small>Opens the saved report. No files change.</small></div>
    </article>}
  </div>;
}
