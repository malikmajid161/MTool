import { useState } from 'react';
import type { Examination } from '../../contracts/examination';
import type { HealthReview } from '../../contracts/health';

export function ReportStatus({data, outside}: {data: Examination | HealthReview; outside?: boolean}) {
  const [active, set] = useState('');
  const local = 'examination_id' in data;
  const target = local ? 'steps' : 'coverage';
  const verdict = outside ? 'Outside scan coverage' : data.verdict?.replaceAll('_',' ');
  const coverage = <a href={'#'+target} onClick={()=>document.getElementById(target)?.setAttribute('open','')}>
    {local ? 'See analysis steps' : 'See coverage and limitations'}
  </a>;
  const items = [
    {key:'progress', label:data.status, detail:<>
      <p>{data.status==='finished' ? 'The check has ended. Review which steps ran and which were skipped.' :
        data.status==='running' ? 'Checking the project. Findings may change as more steps finish.' : data.error || data.summary}</p>{coverage}</>},
    {key:'scope', label:local && data.runs ? 'Execution allowed' : 'Source review', detail:<>
      <p>{local ? data.runs ? 'Mtool had permission to run code. The steps show which tests and tools actually ran.' :
        'Only source files were reviewed. App behavior and tests still need a separate run.' :
        'Review the checked areas before relying on this result. Some steps need permission to run code.'}</p>{coverage}</>},
    {key:'verdict',label:verdict, detail:<>
      <p>{data.summary}</p>
      {data.problems.length && data.status==='finished' ? <a href="#findings">Go to findings</a> : coverage}</>},
  ];
  return <>
    <div className="proof-strip report-status">
      {items.map(i=>i.label && <button key={i.key} type="button" aria-expanded={active===i.key}
        aria-controls="status-explanation" onClick={()=>set(active===i.key?'':i.key)}>
        {i.label}<span aria-hidden="true">⌄</span>
      </button>)}
    </div>
    <div className="status-explanation" id="status-explanation" hidden={!active}>
      {items.find(i=>i.key===active)?.detail}
    </div>
  </>;
}

export function ReportFlow({data, control, count=0}: {
  data:Examination|HealthReview; control?:React.ReactNode; count?:number;
}) {
  if (data.status!=='finished' || !data.problems.length) return null;
  const local = 'examination_id' in data;
  const href = local ? '?examination='+data.examination_id : '?review='+data.review_id;
  const ready = data.problems.filter(p=>p.preview?.status==='ready' && p.verification?.verdict!=='false-alarm');
  const tested = local ? count : ready.length;
  const first = ready[0];
  const target = local ? 'steps' : 'coverage';
  return <nav aria-label="Report next steps" className="report-flow">
    <div>
      <strong>1 · Check complete</strong>
      <span>{local ? data.runs?'Code execution allowed':'Source only' : 'Repository review'}</span>
      <a href={'#'+target} onClick={()=>document.getElementById(target)?.setAttribute('open','')}>See what ran</a>
    </div>
    <div>
      <strong>2 · {data.problems.length} {data.problems.length===1?'finding':'findings'}</strong>
      <span>{data.verification ? data.verification.confirmed+' confirmed in source' : 'Review the evidence'}</span>
      <a href={'?investigation&source='+encodeURIComponent(href)}>Investigate findings</a>
    </div>
    <div>
      <strong>3 · {tested ? tested+(tested===1?' tested change':' tested changes') : 'Manual review'}</strong>
      <span>{tested ? local ? 'Your approval is required' : 'Preview only · GitHub stays unchanged' : 'No tested edit yet'}</span>
      {control ?? (first ? <a href={'#finding-'+encodeURIComponent(first.id)} onClick={()=>{
        const row = document.getElementById('finding-'+first.id);
        row?.querySelector(':scope > details')?.setAttribute('open','');
        const btn=row?.querySelector<HTMLButtonElement>('.repair-jump[aria-expanded=false]');
        btn?.click();
        row?.scrollIntoView?.({block:'start'});
      }}>View tested change</a> : <a href="#findings">See fix options</a>)}
    </div>
  </nav>;
}
