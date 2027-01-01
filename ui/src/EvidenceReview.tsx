import {useEffect,useState} from 'react';
import type {HealthProblem,SourceReceipt} from '../../contracts/health';
import type {auditFiles} from './evidence-review';
import {PathFilter} from './SourceList';

type Audit=Awaited<ReturnType<typeof auditFiles>>;
export type LocalPlan={id:string;href:string;matched:string[]};
export function EvidenceReview({id,receipt,problems,onPlan,revision}:{revision?:string;onPlan?:(plan?:LocalPlan)=>void;id:string;receipt:SourceReceipt;problems:HealthProblem[]}) {
  const [audit,show]=useState<Audit & {local?:string;matched?:string[]}>();
  const [source,label]=useState('');
  const [busy,checking]=useState(false);
  const [failed,setFailed]=useState(false);
  const [limit,more]=useState(50);
  const [filter,search]=useState('');
  useEffect(()=>{
    if(revision || !/^\d{14}-[a-f0-9]{6}$/.test(id))return;
    const stop=new AbortController();
    fetch('/comparisons/index.json',{cache:'no-store',signal:stop.signal})
      .then(r=>r.ok?r.json():[])
      .then(ids=>Array.isArray(ids)&&ids.includes(id)?fetch('/comparisons/'+id+'.json',{cache:'no-store',signal:stop.signal}):null)
      .then(r=>r?.ok?r.json():null).then(value=>{
        if(stop.signal.aborted || !value || value.id!==id || !/^[a-f0-9]{40}$/.test(value.commit) ||
          ![value.excluded,value.missing,value.checks].every(Array.isArray)) return;
        show(old=>old??value);
        label(old=>old||'Tracked files at '+value.commit.slice(0,10));
      }).catch(()=>{});
    return ()=>stop.abort();
  },[id,revision]);
  const href=audit?.local && /^\d{14}-[a-f0-9]{6}$/.test(audit.local) && Array.isArray(audit.matched) &&
    problems.some(p=>audit.matched?.includes(p.id)) ? '?examination='+audit.local+'#fix-checklist' : '';
  useEffect(()=>{onPlan?.(href?{id,href,matched:audit?.matched??[]}:undefined)},[id,href,audit,onPlan]);
  const matches=audit?.excluded.filter(x=>x.path.toLowerCase().includes(filter.toLowerCase()))??[];
  return <section className="evidence-review" aria-label="Files and evidence">
    <h2>Files and evidence</h2>
    <p><strong>{receipt.read.length} source files read</strong> · {receipt.seen} encountered · {receipt.excluded} entries excluded before traversal</p>
    {receipt.limited && <p>Inventory stopped at the source limit. More files may exist.</p>}
    {!audit && <p>The report stores source names only. Compare a checkout to see which files are missing from that list and why.</p>}
    {audit && <>
      <p>{source} · This comparison uses a separate copy. {revision?'The selected files may differ from the reviewed commit.':'The scan did not record its commit.'}</p>
      {href && <p><a className="download" href={href}>Review local fix</a> · Saved plan for the compared checkout. Check the folder and changes before approval.</p>}
      {audit.missing.length>0 && <details><summary>{audit.missing.length} recorded files missing from this copy</summary>{audit.missing.map(x=><p key={x}><code>{x}</code></p>)}</details>}
      <details open>
        <summary>{audit.excluded.length} files outside the source list</summary>
        <p>These files were outside the source scan. Some have separate checks.</p>
        <PathFilter label="Filter excluded paths" value={filter} count={matches.length} total={audit.excluded.length} change={value=>{search(value);more(50)}}/>
        {matches.slice(0,limit).map(x=><div className="evidence-row" key={x.path}><code>{x.path}</code><span>{x.reason}</span></div>)}
        {!matches.length&&<p>No matching paths.</p>}
        {matches.length>limit&&<button onClick={()=>more(limit+50)}>Show more files</button>}
      </details>
      <details open>
        <summary>Independent evidence checks</summary>
        <p>Matches compare a line count or an empty catch pattern with the selected files. They do not prove a runtime failure. Differences may reflect a newer version.</p>
        {audit.checks.map((x,i)=><div className="evidence-row" key={i}><strong>{x.state} · {x.title}</strong><span>{x.detail}</span></div>)}
        {!audit.checks.length&&<p>No findings to compare.</p>}
      </details>
    </>}
    <label className="compare-folder">Compare a local folder
      <input className="sr-only" type="file" multiple {...{webkitdirectory:''}} disabled={busy} onChange={async e=>{
        const files=Array.from(e.target.files??[]);
        e.target.value='';
        if(!files.length)return;
        checking(true);setFailed(false);
        try {
          const entries=files.map(file=>({path:file.webkitRelativePath.split('/').slice(1).join('/'),size:file.size,text:()=>file.text()})).filter(e=>!e.path.split('/').includes('.git'));
          const {auditFiles}=await import('./evidence-review');
          show(await auditFiles(receipt.read,problems,entries));
          label('Selected folder · '+files[0].webkitRelativePath.split('/')[0]);
          search('');more(50);
        } catch { setFailed(true); } finally { checking(false); }
      }}/>
    </label>
    {failed && <p role="alert">Could not compare that folder. Select it again to retry.</p>}
    <small role="status">{busy?'Checking evidence…':'Local comparison only. No uploads or project execution. Up to 5 MB of cited source text.'}</small>
  </section>;
}
