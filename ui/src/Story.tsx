import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';
import {Joint,display} from './CheckResult';
import {destination,hosted} from './hosted';
import {latest,type Latest} from './latest';
import './story.css';

type Task={id:string;name:string;icon:string;title:string;steps:string[];start:[string,string];web?:string[]};
/* The steps use the words on the buttons of the screens they lead to. */
const tasks:Task[]=[
  {id:'connect',name:'Keep my project checked',icon:'M9 15l6-6M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3',title:'Keep my project checked',steps:['Open Projects and paste the path of your project folder.','Select Check folder. Mtool reads the files and does not run your code.','Leave Mtool running. It checks again by itself after a big change.'],start:['Choose my folder','?projects']},
  {id:'website',name:'Check my website',icon:'M3 5h18v14H3zM3 9h18',title:'Check my website',steps:['Open Projects and paste the address of your site.','Confirm that you may test it, then select Check website.','Read what to fix: broken links, errors, access and phone problems.'],web:['Open Website check and paste the address of your site.','Confirm that you may test it, then start the scan.','Read what to fix on each page.'],start:['Check a website',hosted?'?site':'?projects']},
  {id:'security',name:'Find security holes',icon:'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',title:'Find security holes',steps:['Open Projects and check your project folder.','On its card, select Run tests too, then Allow and check now.','Open the full report. Each security problem shows how it was proved.'],start:['Check my project','?projects']},
  {id:'review',name:'Review my code',icon:'M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14',title:'Review my code',steps:['Open Projects and paste a folder path or a GitHub link.','Select the check button and wait for the report.','Start with the first problem. The report shows the file, the line and a suggested change.'],web:['Open Projects and choose files, or paste a public GitHub link.','Start the check and wait for the report.','Start with the first problem in the list.'],start:['Review a project','?projects']},
  {id:'trace',name:'Find where data goes wrong',icon:'M3 12h4l3-8 4 16 3-8h4',title:'Find where data goes wrong',steps:['Open Local trace and set up your project once.','Choose a build and select Run check.','See the first stage where the value changes: browser, API or database.'],start:['Trace a failure','?trace']},
  {id:'fix',name:'Test a fix before I use it',icon:'M4 12l5 5L20 6',title:'Test a fix before I use it',steps:['Open a failed trace and select Find the cause.','Propose a change. Mtool tests it in a copy of your project.','Read the plan. Your files change only after you select Approve and fix.'],start:['Open investigations','?investigation']},
  {id:'recipes',name:'Stop a bug from coming back',icon:'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',title:'Stop a bug from coming back',steps:['Open a verified investigation, name it and select Save as recipe.','Open Recipes and choose the build to test.','Select Run recipe. It repeats every saved case without AI.'],start:['Open my recipes','?recipes']},
  {id:'toolbox',name:'Run one tool',icon:'M3 8h18v12H3zM8 8V4h8v4M3 13h18',title:'Run one tool',steps:['Open the toolbox and choose a tool.','Check its status. Some tools need an install or an account first.','Run it and read the result on the same page.'],web:['Open the toolbox.','Paste your JSON.','Read the result on the same page.'],start:['Open the toolbox','?tools']},
];

/** The visitor's own newest result for the task. Nothing here is written in advance. */
function Recent({task}:{task:string}) {
  const [data,set]=useState<Latest|null>(),[error,fail]=useState(''),[again,retry]=useState(0);
  useEffect(()=>{
    const stop=new AbortController();fail('');set(undefined);
    latest(task,stop.signal).then(r=>{if(!stop.signal.aborted)set(r)}).catch(e=>{if(!stop.signal.aborted)fail((e as Error).message)});
    return ()=>stop.abort();
  },[task,again]);
  const v=data?.values;
  return <section className="story-latest" aria-label="Your latest result">
    <div className="story-latest-head"><h4>Your latest result</h4>{data?.when&&<time dateTime={data.when}>{new Date(data.when).toLocaleString()}</time>}</div>
    {error?<p role="alert">Could not load your results. {error} <button type="button" onClick={()=>retry(n=>n+1)}>Try again</button></p>
    :data===undefined?<p role="status">Loading your latest result…</p>
    :data===null?<p>No result yet. Start above, and the real result appears here.</p>
    :<>
      <strong>{data.title}</strong><p>{data.text}</p>
      {v&&<div className="story-values"><div><small>{v.leftName}</small><b>{display(v.left)}</b></div><Joint outcome="violated" left={v.left} right={v.right} leftName={v.leftName} rightName={v.rightName}/><div data-tone="bad"><small>{v.rightName}</small><b>{display(v.right)}</b></div></div>}
      {data.facts&&<dl>{data.facts.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      {!!data.lines?.length&&<ul>{data.lines.map((l,i)=><li key={i} data-tone={l.tone}>{l.text}{l.place&&<code>{l.place}</code>}</li>)}</ul>}
      <a href={data.open[1]}>{data.open[0]} <span aria-hidden="true">→</span></a>
    </>}
  </section>;
}

/** Answers "what can I do here, and how?". The visitor chooses a task; nothing moves by itself. */
export function Story(){
  const base=useId();
  const [active,choose]=useState(0);
  const tabs=useRef<(HTMLButtonElement|null)[]>([]);
  function keys(event:KeyboardEvent){
    const next={ArrowDown:active+1,ArrowRight:active+1,ArrowUp:active-1,ArrowLeft:active-1,Home:0,End:tasks.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    const index=(next+tasks.length)%tasks.length;
    choose(index);tabs.current[index]?.focus();
  }
  const task=tasks[active],desktop=hosted&&!task.web,steps=hosted&&task.web||task.steps;
  return <section className="story" aria-labelledby={base+'title'}>
    <div className="story-head"><h2 id={base+'title'}>What do you want to do?</h2><p>Choose a task. You get the steps, a button to start{hosted?'.':' and your own latest result.'}</p></div>
    <div className="story-layout">
      <div className="story-tabs" role="tablist" aria-label="Tasks" onKeyDown={keys}>
        {tasks.map((item,i)=><button type="button" role="tab" key={item.id} id={base+item.id} ref={node=>{tabs.current[i]=node}}
          aria-selected={i===active} aria-controls={base+'panel'} tabIndex={i===active?0:-1} onClick={()=>choose(i)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.icon}/></svg>{item.name}</button>)}
      </div>
      <div className="story-panel" role="tabpanel" id={base+'panel'} aria-labelledby={base+task.id}>
        <div className="story-guide" key={task.id+'guide'}>
          <h3>{task.title}</h3>
          <ol className="story-steps">{steps.map(step=><li key={step}>{step}</li>)}</ol>
          <a className="story-start" href={destination(desktop?'?projects':task.start[1])}>{desktop?'See what works in the browser':task.start[0]} <span aria-hidden="true">→</span></a>
          {desktop&&<p className="story-desktop">This task needs Mtool on your computer. Run <code>npm start</code> in the Mtool folder.</p>}
        </div>
        {!hosted&&<Recent key={task.id} task={task.id}/>}
      </div>
    </div>
  </section>;
}
