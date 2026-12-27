import {useEffect,useRef,useState} from 'react';
import {Recent} from './Landing';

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
    <section className="activity-feed">
      <h2>Recent activity</h2>
      <div className="tool-groups" role="group" aria-label="Activity type">
        <button aria-pressed={!local} onClick={()=>{show(true);change(false)}}>Website checks</button>
        <button aria-pressed={local} onClick={()=>{show(true);change(true)}}>Local traces</button>
      </div>
      {seen && <Recent local={local} key={String(local)} onLatest={ignoreLatest}/>}
      <a href="?activity">Explore activity</a>
    </section>
    <section className="guide-steps">
      <h2>How Mtool works</h2>
      {steps.map(([title,body],i)=><details key={title} open={i===0}>
        <summary><span>0{i+1}</span>{title}</summary>
        <p>{body}</p>
      </details>)}
    </section>
  </div>
}
