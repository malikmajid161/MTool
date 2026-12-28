import {hosted,destination} from './hosted';
import {LayoutReview} from './LayoutReview';
import {LocalAnswer} from './WebSources';
import {followUp,rank,retrieveManual} from './retrieve';
import { useEffect, useId, useRef, useState } from 'react';
import type { HealthProblem } from '../../contracts/health';
import {DisclosureIcon} from './DisclosureIcon';
import { request } from './api';
import type {ChatEvent} from '../../contracts/report-chat';

type Source = { key:string; label:string; date:string; url:string; id:string; field:string };
type Turn = { id:number; text:string; context:string; hits:HealthProblem[] };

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

const topics = [
  [/\b(investigations?|investigate|trigger|root cause)\b/i,'Choose a saved trace to investigate what triggered the failure. Review the evidence before approving a change.','Open investigations','?investigation'],
  [/\b(home|landing)\b/i,'Open Home for the workflow guide and recent activity.','Go home','/'],
  [/\b(?:purpose|what is|what does|explain|tell me about|introduce)\b.*\b(?:m[ -]?tools?|this (?:app|tool))\b|\bm[ -]?tools?\b.*\b(?:purpose|kya|kia|kis liye|kaam|used for)\b|^m[ -]?tools?[?!.]*$/i,
    'Mtool checks websites and source code, helps you trace failures, and tests proposed fixes in a copy. For supported fixes, it asks for your approval before changing your project, then runs the check again.',
    'Explore Mtool','/'],
  [/\b(website|site|url|links?|pages?|accessibility)\b/i, 'Enter the website address and confirm you have permission. Set a page limit, then start the check. Open the report to compare desktop and mobile captures.', 'Open website check','?site'],
  [/\b(recipes?|repeat|regression)\b/i, 'Open Recipes to rerun saved cases. Choose a configured project first if there are no recipes.', 'Browse recipes','?recipes'],
  [/\b(trace|failure|bug|api|database|failed|error)\b/i,'Choose a configured project. Compare a passing case with a failing one and look for the first difference across browser, API and database evidence.', 'Start a local trace','?trace'],
  [/\b(report|reports|results?|history|activity)\b/i,'Open Activity to review past checks. Use the Saved reports tab in this chat to look up a file or issue in a completed project report.', 'Browse activity','?activity'],
  [/\b(tool|tools|toolbox|pytest|playwright)\b/i,'Choose a category in Toolbox. Check the tool requirements and inputs before you start a run.', 'Open toolbox','?tools'],
  [/\b(project|folder|code|github|repo|repository|files?)\b/i,'Open Projects and choose Analyze for a local folder or GitHub for a public repository. A source review reads files without running your app.', 'Open projects','?projects'],
] as const;

export function ReportChat({guide=false}:{guide?:boolean}) {
  const [mode,select]=useState(guide?0:1);
  const [reports,load]=useState(!guide);
  const [backward,reverse]=useState(false);
  return <>
    <div className="chat-mode" data-mode={mode} role="group" aria-label="Chat mode">
      {['Quick guide','Saved reports'].map((label,i)=>
        <button key={label} aria-label={label} aria-pressed={mode===i} onClick={()=>{
          if(i===mode)return;
          reverse(i<mode);select(i);if(i===1)load(true);
        }}><span className="full-chat-label">{label}</span><span className="small-chat-label">{["Guide","Reports"][i]}</span></button>)}
    </div>
    <div className="chat-panes" data-back={backward}>
      <div hidden={mode!==0}><Conversation key="guide"/></div>
      <div hidden={mode!==1}>{hosted ? <section className="host-reports"><h3>Reports from this tab</h3><p>Review the browser checks you ran in this tab.</p><a href={destination('?activity')}>Open activity</a></section> : reports && <Reports/>}</div>

    </div>
  </>;
}

function Reports() {
  const scope=useId();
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
      <label htmlFor={scope}>Search in report</label>
      <select id={scope} aria-label="Search in report" value={source.key} onChange={e=>select(list.find(s=>s.key===e.target.value))}>
        {list.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      {source.date && <small className="source-date">{source.date}</small>}
      <Conversation key={source.key} source={source}/>
    </> : <p>No completed reports available. <a href="?projects">Open projects</a></p>}
  </>;
}

function SearchFallback({unresolved=false}:{unresolved?:boolean}){
  return <article className="search-fallback">
    <strong>{unresolved?'Let’s narrow it down.':'No matching local information.'}</strong>
    <span>Live web search is unavailable. Try the exact error or look for a matching finding in Saved reports.</span>
  </article>;
}

function ReportStream({source,question,rows}:{source:Source;question:string;rows:HealthProblem[]}){
  const ref=useRef<EventSource|null>(null);
  const [ids,cite]=useState<string[]>([]);
  const [reply,append]=useState('');
  const [busy,working]=useState(false);
  const [notice,say]=useState('');
  useEffect(()=>()=>{ref.current?.close();ref.current=null},[]);
  function stop(message:string){
    ref.current?.close();ref.current=null;
    working(false);say(message);
  }
  function ask(){
    if(ref.current)return;
    append('');cite([]);working(true);say('Connecting…');
    const stream=new EventSource(source.url+'/chat?q='+encodeURIComponent(question));
    ref.current=stream;
    stream.onerror=()=>{if(ref.current===stream)stop('Stream interrupted. Check your local Mtool server.')};
    stream.onmessage=({data})=>{
      if(ref.current!==stream)return;
      try{
        const ev:ChatEvent=JSON.parse(data);
        switch(ev.kind){
          case 'status':
            if(ev.state==='off')stop('AI is off. Set GROQ_API_KEY in .env and restart Mtool.');
            else say('Reading report findings…');
            break;
          case 'sources':cite(rows.filter(r=>ev.ids?.includes(r.id)).map(r=>r.id));break;
          case 'delta':
            if(typeof ev.text!=='string')throw Error();
            say('');append(old=>old+ev.text);break;
          case 'done':stop('');break;
          case 'error':stop('Could not complete the AI answer. Your local results are still available.');break;
          default:throw Error();
        }
      }catch{stop('Invalid stream response.')}
    };
  }
  return <article className="report-stream">
    <strong>AI answer</strong>
    <small>Sends this question and matching findings to the configured provider. Usage may cost money.</small>
    <button onClick={busy?()=>stop('Stopped'):ask}>{busy?'Stop response':'Ask AI'}</button>
    {notice&&<span role="status">{notice}</span>}
    {busy&&!reply&&<div className="reply-dots" aria-hidden="true"><i/><i/><i/></div>}
    {reply&&<p aria-busy={busy}>{reply}</p>}
    {ids.map(id=><a key={id} href={'?'+source.key+'#finding-'+encodeURIComponent(id)}>{id} · {rows.find(r=>r.id===id)?.title}</a>)}
  </article>;
}

function Conversation({source}:{source?:Source}) {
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
    if(!source)return;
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
  if(source && !problems)return <p role="status" className="reading-report">Reading findings <i/><i/><i/></p>;
  if(source && !problems?.length)return <p>This report has no recorded findings. <a href={'?'+source.key}>Check coverage</a></p>;
  function search(query:string) {
    if(!query.trim() || pending)return;
    const last=turns.at(-1);
    const context=last && followUp(query) ? last.context : query.trim();
    const rows=problems??[];
    const matches=rank(context,rows.map(p=>[p.title,p.area,p.why,p.fix,p.place?.file].join(' ')));
    const hits=matches.slice(0,3).map(i=>rows[i]);
    const id=++sequence.current;
    setPending(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    update(old=>[...old.slice(-19),{id,text:query.trim(),context,hits}]);
    field.current?.focus({preventScroll:true});
    edit('');
  }
  return <>
    <div className="conversation" ref={log} role="log" aria-label={source?'Report search history':'Guide conversation'} tabIndex={0}>
      {!turns.length && (source ? <p>Search this report by keyword, file or area. Results come directly from saved findings.</p> :
        <div className="chat-welcome">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M8 10v1m8-1v1m-7 3q3 3 6 0"/></svg>
          <strong>Hi! I’m your Mtool guide.</strong>
          <span>What would you like to check today?</span>
        </div>)}
      {turns.map((turn,i)=><div key={turn.id} className="chat-turn">
        <div className="user-message">
          <p className="question">{turn.text}</p>
          <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round">
            <circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 5 0 0 1 16 0v2"/>
          </svg>
        </div>
        <div className="assistant-message">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M2 20V4l4 2v14zm6 0V7l4 2v11zm6 0V9l4-2v13zm6 0V6l3-2v16z"/></svg>
        {pending && i===turns.length-1 ?
          <div className="reply-dots" role="status" aria-label={source?'Preparing report matches':'Preparing a guide reply'}>
            <i/><i/><i/>
          </div> : <div className="chat-reply">
        {!hosted&&source?.field==='examination_id'&&<ReportStream source={source} question={turn.text} rows={problems??[]}/>}
        {/still (?:not|broken|failing|stuck)|didn.t (?:work|help)|not (?:fixed|solved|working)|unresolved|(?:hal|solve|kaam|theek|fix) (?:nai|nahi|ni)|(?:nai|nahi|ni) (?:hua|hoa|chal|ho raha)/i.test(turn.text) ? <SearchFallback unresolved/> : <>
        {!source ? <GuideReply text={turn.context} detail={turn.context!==turn.text}/> : !turn.hits.length && <Answer text="No matching findings. Try a file name or keyword."/>}
        {source && turn.hits.length>0 && <LocalAnswer question={turn.context+' '+turn.text} evidence={turn.hits.map(p=>[p.title,p.why,p.fix].join(' '))}/>}
        {source && turn.hits.map(p=><article key={p.id} className="finding-answer">
          <strong>What happened</strong>
          <a href={'?'+source.key+'#finding-'+encodeURIComponent(p.id)}>{p.title} ↗</a>
          <strong>Why it matters</strong>
          <Answer text={p.why}/>
          <strong>Next step</strong>
          <Answer text={p.fix} delay={700}/>
          {p.place && <code>{p.place.file}:{p.place.line}</code>}
        </article>)}
        </>}
        </div>}
        </div>
      </div>)}
    </div>
    <div className="suggestions">{(source ? [...new Set(problems?.map(p=>p.area))].slice(0,3) : ['Check a website','Review code','Trace a bug']).map(area=>
      <button key={area} disabled={pending} onClick={()=>search(area)} aria-label={area}>{!source && area==='Check a website'?<><span className="full-chat-label">{area}</span><span className="small-chat-label">Website</span></>:area}</button>)}</div>
    <form onSubmit={e=>{e.preventDefault();search(text)}}>
      <input ref={field} aria-label={source?'Search findings':'Ask the guide'} type={source?'search':'text'} maxLength={180} placeholder={source?'Search findings…':'Type a question…'} value={text} onChange={e=>edit(e.target.value)}/>
      <button className="primary" disabled={pending || !text.trim()} aria-label={source?'Search':'Send message'}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 20V4m-7 7 7-7 7 7"/></svg>
      </button>
    </form>
  </>;
}

const shortcutIcons=['home','globe','branch','list','folder','watch','inspect','setup'] as const;
const paths = {
  '/': ['Inspect','Trace','Recheck'],
  '?site': ['URL','Check','Report'],
  '?trace': ['Project','Trace','Evidence'],
  '?recipes': ['Project','Recipe','Rerun'],
  '?projects': ['Source','Analyze','Findings'],
  '?activity': ['Activity','Report','Findings'],
  '?investigation': ['Trace','Trigger','Evidence'],
  '?tools': ['Tool','Inputs','Run'],
};

function GuideReply({text,detail}:{text:string;detail:boolean}){
  const query=text.replace(/\bm[ -]?tools?\b/gi,'Mtool').replace(/\s+/g,' ').trim();
  if(/^(?:show |list )?(?:all screens|all pages|all shortcuts|navigation|menu|sari screens|sab screens)[?.!]*$/i.test(query))
    return <article className="chat-links"><strong>Choose a screen</strong><nav aria-label="Assistant shortcuts">{Object.keys(paths).map((path,i)=>
        <a key={path} href={destination(path)}><DisclosureIcon name={shortcutIcons[i]}/>{['Home','Website check','Local trace','Recipes','Projects','Activity','Investigations','Toolbox'][i]}</a>)}</nav></article>;
  if(/^(?:hi|hey|hello|salam|assalam[ -]?o?[ -]?alaikum)[!.? ]*$/i.test(query))
    return <Answer text={/salam|alaikum/i.test(query)?'Wa alaikum assalam! Aaj website check karni hai, code review karna hai ya koi bug samajhna hai?':'Hello! What are you working on today? I can help you check a site, review code or trace a bug.'}/>;
  if(/\b(ui|ux|interface|redesign|design skill)\b/i.test(query))
    return <article className="guide-answer">
      <strong>Improve your project’s UI</strong>
      {hosted ? <a href="?projects">Review project files</a> : <LayoutReview/>}
    </article>;
  const match=topics.find(([pattern])=>pattern.test(query));
  const refs=retrieveManual(query,match?.[3],detail);
  const evidence=refs.map(r=>r.text);
  const sources=<>{refs.map(r=><blockquote key={r.line}><small>README · line {r.line}</small>{r.text}</blockquote>)}</>;
  if(!match && refs.length)return <article><LocalAnswer manual question={query} evidence={evidence}/>{sources}</article>;
  if(!match)return <SearchFallback/>;
  return <article className="guide-answer">
    <LocalAnswer manual question={detail?'Explain in more detail: '+query:query} evidence={[match[1],...evidence]}/>
    <ol className="answer-path" aria-label="Suggested workflow">
      {paths[match[3]].map(title=><li key={title}>
        <DisclosureIcon name={title==='URL'?'branch':title==='Run'||title==='Rerun'?'terminal':
          title==='Inputs'||title==='Tool'?'setup':title==='Activity'||title==='Trace'||title==='Check'||title==='Analyze'?'watch':
          title==='Project'||title==='Source'?'folder':'list'}/>{title}
      </li>)}
    </ol>
    {!detail && <Answer text={match[1]}/>}
    {detail ? sources : refs.length>0 && <details><summary>Source · README</summary>{sources}</details>}
    <a href={destination(match[3])}>{match[2]} ↗</a></article>;
}

// Reserve the final bubble height. Expose one complete answer to assistive technology.
function Answer({text,delay=0}:{text:string;delay?:number}){
  const words=text.split(/(?<=\s)/);
  const size=Math.ceil(words.length/36);
  const chunks=[];
  for(let i=0;i<words.length;i+=size)chunks.push(words.slice(i,i+size).join(''));
  return <p>
    <span className="answer-accessible">{text}</span>
    <span aria-hidden="true" className="answer-words">{chunks.map((word,i)=>
      <span key={i} style={{animationDelay:(delay+i*42)+'ms'}}>{word}</span>)}</span>
  </p>;
}
