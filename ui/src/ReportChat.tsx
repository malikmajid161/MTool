import { useEffect, useRef, useState } from 'react';
import type { HealthProblem } from '../../contracts/health';
import { request } from './api';

type Source = { key:string; label:string; date:string; url:string; id:string; field:string };
type Turn = { id:number; text:string; hits:HealthProblem[] };

async function sources(signal:AbortSignal) {
  const kinds = [
    ['review','/api/health-reviews','review_id'],
    ['examination','/api/examinations','examination_id'],
  ];
  const groups = await Promise.allSettled(kinds.map(async ([route,base,field])=>{
    const rows = await request<Record<string,string>[]>(base,{signal});
    if (!Array.isArray(rows)) throw Error('Invalid reports');
    return rows.flatMap(row=>{
      const id=row?.[field];
      if (typeof id!=='string'|| !/^[\w-]+$/.test(id) || row.status!=='finished' || typeof row.project!=='string') return [];
      const date=Date.parse(row.started_at);
      return [{key:route+'='+id,id,field,url:base+'/'+id,
        label:row.project+' / '+route+' / '+id,date:Number.isFinite(date)?new Date(date).toLocaleString():''}];
    });
  }));
  return {items:groups.flatMap(g=>g.status==='fulfilled'?g.value:[]),partial:groups.some(g=>g.status==='rejected')};
}

export function ReportChat() {
  const [list,setList]=useState<Source[]>();
  const [source,select]=useState<Source>();
  const [partial,setPartial]=useState(false);
  const [revision,retry]=useState(0);
  useEffect(()=>{
    const c=new AbortController();
    sources(c.signal).then(({items,partial})=>{
      if(c.signal.aborted)return;
      setList(items);
      setPartial(partial);
      const params=new URLSearchParams(location.search);
      select(items.find(s=>params.has(s.key.split('=')[0],s.id)) ?? items[0]);
    });
    return ()=>c.abort();
  },[revision]);
  if(!list)return <p role="status">Loading reports…</p>;
  return <>
    {partial && <p role="alert">Some reports could not be loaded. <button onClick={()=>retry(n=>n+1)}>Retry</button></p>}
    {source ? <>
      <label htmlFor="report-scope">Search in report</label>
      <select id="report-scope" aria-label="Search in report" value={source.key} onChange={e=>select(list.find(s=>s.key===e.target.value))}>
        {list.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      {source.date && <small className="source-date">{source.date}</small>}
      <Conversation key={source.key} source={source}/>
    </> : <p>No completed reports available. <a href="?projects">Open projects</a></p>}
  </>;
}

function Conversation({source}:{source:Source}) {
  const [problems,setProblems]=useState<HealthProblem[]>();
  const [failed,fail]=useState(false);
  const [revision,retry]=useState(0);
  const [text,edit]=useState('');
  const [turns,update]=useState<Turn[]>([]);
  const sequence=useRef(0);
  const [pending,setPending]=useState(false);
  const field=useRef<HTMLInputElement>(null);
  const log=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const c=new AbortController();
    fail(false);
    request<Record<string,unknown>>(source.url,{signal:c.signal}).then(report=>{
      if(c.signal.aborted)return;
      if(report[source.field]!==source.id || !Array.isArray(report.problems) ||
        !report.problems.every(p=>p && [p.id,p.title,p.area,p.why,p.fix].every(v=>typeof v==='string')))
        throw Error('Invalid findings');
      setProblems(report.problems);
    }).catch(()=>{if(!c.signal.aborted)fail(true)});
    return ()=>c.abort();
  },[source,revision]);
  useEffect(()=>{
    if (!pending) return;
    const timer=window.setTimeout(()=>setPending(false),1100);
    return ()=>window.clearTimeout(timer);
  },[pending]);
  useEffect(()=>{
    const box=log.current;
    const turn=box?.lastElementChild;
    if (!box || !turn || !turns.length) return;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.scrollTo?.({top: Math.min(box.scrollHeight-box.clientHeight,
      box.scrollTop+turn.getBoundingClientRect().top-box.getBoundingClientRect().top-12),
      behavior: reduced?'auto':'smooth'});
  },[turns,pending]);
  if(failed)return <p role="alert">Cannot read this report. <button onClick={()=>retry(n=>n+1)}>Retry</button></p>;
  if(!problems)return <p role="status" className="reading-report">Reading findings <i/><i/><i/></p>;
  if(!problems.length)return <p>This report has no recorded findings. <a href={'?'+source.key}>Check coverage</a></p>;
  function search(query:string) {
    const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if(!words.length || !problems || pending)return;
    const hits=problems.filter(p=>{
      const content=[p.title,p.area,p.why,p.fix,p.place?.file].join(' ').toLowerCase();
      return words.every(word=>content.includes(word));
    }).slice(0,3);
    const id=++sequence.current;
    setPending(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    update(old=>[...old.slice(-19),{id,text:query.trim(),hits}]);
    field.current?.focus({preventScroll:true});
    edit('');
  }
  return <>
    <div className="conversation" ref={log} role="log" aria-label="Report search history" tabIndex={0}>
      <p>Search this report by keyword, file or area. Results come directly from saved findings.</p>
      {turns.map((turn,i)=><div key={turn.id} className="chat-turn">
        <p className="question">{turn.text}</p>
        {pending && i===turns.length-1 ?
          <div className="reply-dots" role="status" aria-label="Preparing report matches">
            <i/><i/><i/>
          </div> : <div className="chat-reply">
        {!turn.hits.length && <p>No matching findings. Try a shorter keyword.</p>}
        {turn.hits.map(p=><article key={p.id}>
          <a href={'?'+source.key+'#finding-'+encodeURIComponent(p.id)}>{p.title} ↗</a>
          <p>{p.why}</p><p>{p.fix}</p>
          {p.place && <code>{p.place.file}:{p.place.line}</code>}
        </article>)}
        </div>}
      </div>)}
    </div>
    <div className="suggestions">{[...new Set(problems.map(p=>p.area))].slice(0,3).map(area=>
      <button key={area} disabled={pending} onClick={()=>search(area)}>{area}</button>)}</div>
    <form onSubmit={e=>{e.preventDefault();search(text)}}>
      <input ref={field} aria-label="Search findings" type="search" maxLength={180} placeholder="Search findings…" value={text} onChange={e=>edit(e.target.value)}/>
      <button className="primary" disabled={pending || !text.trim()} aria-label="Search">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 20V4m-7 7 7-7 7 7"/></svg>
      </button>
    </form>
  </>;
}
