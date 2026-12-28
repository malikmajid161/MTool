import {useEffect,useState} from 'react';
import type {HealthProblem,SourceReceipt} from '../../contracts/health';
import {auditFiles} from './evidence-review';

type Audit=Awaited<ReturnType<typeof auditFiles>>;
export function EvidenceReview({id,receipt,problems}:{id:string;receipt:SourceReceipt;problems:HealthProblem[]}) {
  const [audit,show]=useState<Audit>();
  const [source,label]=useState('');
  const [busy,checking]=useState(false);
  const [limit,more]=useState(50);
  const [filter,search]=useState('');
  useEffect(()=>{
    if(!/^\d{14}-[a-f0-9]{6}$/.test(id))return;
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
  },[id]);
  const matches=audit?.excluded.filter(x=>x.path.toLowerCase().includes(filter.toLowerCase()))??[];
  return <section className="evidence-review" aria-label="Files and evidence">
    <h2>Files and evidence</h2>
    <p><strong>{receipt.read.length} source files read</strong> · {receipt.seen} encountered · {receipt.excluded} entries excluded before traversal</p>
    {receipt.limited && <p>Inventory stopped at the source limit. More files may exist.</p>}
    {!audit && <p>The report stores source names only. Compare a checkout to see which files are missing from that list and why.</p>}
    {audit && <>
      <p>{source} · This comparison uses a separate copy. The scan did not record its commit.</p>
      {audit.missing.length>0 && <details><summary>{audit.missing.length} recorded files missing from this copy</summary>{audit.missing.map(x=><p key={x}><code>{x}</code></p>)}</details>}
      <details open>
        <summary>{audit.excluded.length} files outside the source list</summary>
        <p>These files were outside the source scan. Some have separate checks.</p>
        <div className="path-filter">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
          <input type="search" placeholder="Search files" aria-label="Filter excluded paths" value={filter} onChange={e=>{search(e.target.value);more(50)}}/>
          <span aria-live="polite">{matches.length} / {audit.excluded.length}</span>
        </div>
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
        checking(true);
        try {
          const entries=files.map(file=>({path:file.webkitRelativePath.split('/').slice(1).join('/'),size:file.size,text:()=>file.text()})).filter(e=>!e.path.split('/').includes('.git'));
          show(await auditFiles(receipt.read,problems,entries));
          label('Selected folder · '+files[0].webkitRelativePath.split('/')[0]);
          search('');more(50);
        } finally { checking(false); }
      }}/>
    </label>
    <small role="status">{busy?'Checking evidence…':'Local comparison only. No uploads or project execution. Up to 5 MB of cited source text.'}</small>
  </section>;
}
