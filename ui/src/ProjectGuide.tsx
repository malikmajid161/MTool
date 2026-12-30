import {hosted} from './hosted';
import {useEffect,useRef,useState} from 'react';
import {lazy,Suspense} from 'react';
const Recent=lazy(()=>import('./Landing').then(m=>({default:m.Recent})));

const ReportChat=lazy(()=>import('./ReportChat').then(m=>({default:m.ReportChat})));
const ignoreLatest=()=>{};
const steps=[
  ['Inspect','Start with a folder or a public repository. A source review reads files without running the app.'],
  ['Trace','For a configured project, compare a working case with a failing one. Look for the first difference in browser, API and database evidence.'],
  ['Review a fix','Inspect the suggested change and its scope. Supported fixes need your approval before they change the project.'],
  ['Repeat','Save verified cases as a recipe. Run them again on a selected build to check for regressions.'],
];

export function ProjectGuide(){
  const [local,change]=useState(false);
  const [seen,show]=useState(false);
  const section=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!section.current || typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){show(true);observer.disconnect()}
    });
    observer.observe(section.current);
    return ()=>observer.disconnect();
  },[]);
  return <div ref={section} className="project-guide" data-seen={seen}>
    <section className="guide-steps">
      <span className="journey">From a symptom to a repeatable check</span>
      <h2>How Mtool works</h2>
      {steps.map(([title,body],i)=><details key={title} open={i===0}>
        <summary><span>0{i+1}</span>{title}</summary>
        <p>{body}</p>
      </details>)}
    </section>
    <section className="report-chat inline-chat" id="assistant" aria-label="Mtool assistant">
      <div className="assistant-head"><span className="signal-dots" aria-hidden="true"><i/><i/><i/></span>
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path d="M24 13V6" stroke="currentColor" strokeWidth="3"/>
          <circle cx="24" cy="6" r="3" fill="currentColor"/>
          <rect x="4" y="12" rx="13" width="40" height="30" fill="currentColor"/>
          <g fill="var(--on-accent)"><rect x="14" y="21" width="5" height="9" rx="2.5"/><rect x="29" y="21" width="5" height="9" rx="2.5"/></g>
          <path d="M20 34q4 3 8 0" fill="none" stroke="var(--on-accent)" strokeWidth="2" strokeLinecap="round"/>
        </svg>
        <div><h2>Mtool assistant</h2><small>{hosted?'Browser guide':'Local guide & report search'}</small></div>
      </div>
      <Suspense fallback={<p role="status">Opening assistant…</p>}><ReportChat guide/></Suspense>
    </section>
    {!hosted && <section className="activity-feed">
      <h2>Recent activity</h2>
      <div className="tool-groups" role="group" aria-label="Activity type">
        <button aria-pressed={!local} onClick={()=>{show(true);change(false)}}>Website checks</button>
        <button aria-pressed={local} onClick={()=>{show(true);change(true)}}>Local traces</button>
      </div>
      {seen && <Suspense fallback={<p role="status">Loading activity…</p>}><Recent local={local} key={String(local)} onLatest={ignoreLatest}/></Suspense>}
      <a href="?activity">Explore activity</a>
    </section>}

  </div>
}
