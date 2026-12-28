import {ProjectTitle} from './ProjectTitle';
import {Robot} from './Robot';
import './projects.css';
import {useState,useRef,useEffect} from 'react';
import {Header} from './Header';
import {Welcome} from './Welcome';
import {scanRepository,scanSite} from './remote-input';
import {DisclosureIcon} from './DisclosureIcon';
import './browser-desk.css';

const screens={
 projects:['Projects','Choose a source to start your review.','folder'],
 site:['Website check','Follow internal links and check page status, metadata and accessibility markup.','globe'],
 trace:['Local trace','Compare two response bodies line by line. The first difference is a starting point for investigation.','branch'],
 tools:['Toolbox','Validate and format JSON in this browser.','setup'],
 activity:['Activity','Recent browser checks in this tab. Closing it clears the history.','watch'],
 investigation:['Investigations','Review issues found by this tab’s checks. Source text stays out of history.','inspect'],
 recipes:['Recipes','Run a repeatable check with fresh input.','list']
} as const;
type Route=keyof typeof screens;
type Entry={route:Route;time:number;summary:string;issues:string[]};
const storageKey='browser-checks-v1';
function historyRows():Entry[]{
  try{
    const data=JSON.parse(sessionStorage.getItem(storageKey)||'[]');
    if(!Array.isArray(data))return [];
    return data.slice(0,30).filter(r=>r && typeof r.route==='string' && Object.hasOwn(screens,r.route)
      && Number.isFinite(r.time) && typeof r.summary==='string' && Array.isArray(r.issues)
      && r.issues.every((s:unknown)=>typeof s==='string'));
  }catch{return []}
}
export function inspectMarkup(input:string){
  if(!/<[a-z][^>]*>/i.test(input))throw Error('Paste HTML source, including the tags.');
  const t=document.createElement('template');
  t.innerHTML=input;
  const root=t.content;
  const issues:string[]=[];
  if(!root.querySelector('title')?.textContent?.trim())issues.push('Add a descriptive page title.');
  if(!root.querySelector('meta[name="viewport"]'))issues.push('Add a viewport meta tag for mobile layouts.');
  if(!root.querySelector('h1'))issues.push('No H1 in the HTML source. JavaScript-rendered headings were not checked.');
  const missing=root.querySelectorAll('img:not([alt])').length;
  if(missing)issues.push(missing+' images lack an alt attribute.');
  return issues;
}

export function BrowserDesk(){
  const params=new URLSearchParams(location.search);
  const route=(Object.keys(screens) as Route[]).find(k=>params.has(k));
  return route?<Desk route={route}/>:<Welcome/>;
}
function Desk({route}:{route:Route}){
  const [title,description,icon]=screens[route];
  const [rows,save]=useState(historyRows);
  const [left,edit]=useState(''),[right,compare]=useState('');
  const [error,fail]=useState(''),[output,show]=useState('');
  const [result,report]=useState<Entry>();
  const [busy,setBusy]=useState(false);
  const [progress,update]=useState('');
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  const [files,setFiles]=useState<File[]>([]);
  const [mode,choose]=useState(route==='site'?(new URLSearchParams(location.search).has('paste')?'Paste HTML':'Website'):new URLSearchParams(location.search).has('github')?'GitHub':'Files');
  const [address,setAddress]=useState('');
  const [permission,allow]=useState(false);
  const remote=mode==='Website'||mode==='GitHub';
  const history=route==='activity'||route==='investigation';
  const visible=route==='investigation'?rows.filter(row=>row.issues.length):rows;
  function reset(){fail('');show('');report(undefined)}
  async function run(){
    reset();setBusy(true);
    const controller=new AbortController();
    active.current=controller;
    update('Starting…');
    try{
      const issues:string[]=[];
      let summary='';
      if(mode==='GitHub'){
        const r=await scanRepository(address,update,controller.signal,inspectMarkup);
        summary=r.slug+' · '+r.checked+' of '+r.total+' files inspected · '+r.skipped+' skipped · '+r.failed+' unread';
        for(const issue of r.issues)issues.push(issue);
        if(r.failed)issues.push('Incomplete scan. Review unread paths below.');
        show('Commit '+r.revision.slice(0,10)+'\n'+r.lines.join('\n'));
      }else if(mode==='Website'){
        if(!permission)throw Error('Confirm permission to check this site.');
        const r=await scanSite(address,update,controller.signal);
        summary=r.summary;issues.push(...r.issues);show(r.lines.join('\n'));
      }else if(route==='projects'){
        const selected=files;
        if(!selected.length||selected.length>20||selected.some(f=>f.size>500000))throw Error('Select 1–20 files, up to 500 KB each.');
        const lines=[];
        for(const [i,file] of selected.entries()){
          if(!/\.(html?|json|js|ts|tsx|jsx|css|py|txt)$/i.test(file.name))throw Error('Select HTML, JSON, JavaScript, TypeScript, CSS, Python or text files.');
          const text=await file.text();
          const prefix='File '+(i+1)+' · ';
          if(/\.html?$/i.test(file.name)){
            try{issues.push(...inspectMarkup(text).map(s=>prefix+s))}catch{issues.push(prefix+'No HTML tags found.')}
          }else if(/\.json$/i.test(file.name)){
            try{JSON.parse(text)}catch{issues.push(prefix+'Invalid JSON syntax.')}
          }else if(/^(<<<<<<< |>>>>>>> )/m.test(text))issues.push(prefix+'Possible unresolved merge marker.');
          lines.push(prefix+file.name+' · '+(text?text.split('\n').length:0)+' lines');
        }
        summary=selected.length+' files inspected';show(lines.join('\n'));
      }else if(route==='site'){
        issues.push(...inspectMarkup(left));summary='4 markup checks completed';
      }else if(route==='tools'){
        let parsed;
        try{parsed=JSON.parse(left)}catch{throw Error('Invalid JSON. Check the quotes, commas and brackets.')}
        show(JSON.stringify(parsed,null,2));summary='Valid JSON';
      }else if(route==='trace'){
        const a=left.split('\n'),b=right.split('\n');
        let first=0;
        while(first<a.length&&a[first]===b[first])first++;
        if(first===Math.max(a.length,b.length))summary='Both responses match';
        else{
          summary='First difference on line '+(first+1);
          issues.push(summary);
          show('Expected  '+(a[first]??'[missing]')+'\nActual    '+(b[first]??'[missing]'));
        }
      }
      const entry={route:mode==='Website'?'site' as const:route,time:Date.now(),summary,issues};
      report(entry);
      const next=[entry,...rows].slice(0,30);save(next);
      try{sessionStorage.setItem(storageKey,JSON.stringify(next))}catch{fail('This browser blocked history storage.')}
    }catch(e){fail(controller.signal.aborted?'Scan stopped.':e instanceof Error?e.message:'Could not read this input.')}
    finally{setBusy(false)}
  }
  const project=route==='projects';
  const form=<><section className={project?'hub-main':undefined}>
      <div data-scan={busy?'running':error?'error':result?'finished':undefined}>
      {(route==='projects'||route==='site')&&<div className="source-picker" role="group" aria-label="Check source">
        {(route==='projects'?['Files','GitHub','Website']:['Website','Paste HTML']).map(option=>
          <button key={option} disabled={busy} aria-pressed={option===mode} onClick={()=>{if(option!==mode){reset();choose(option);setAddress('');setFiles([]);allow(false)}}}>
            <DisclosureIcon name={option==='Files'?'folder':option==='GitHub'?'branch':option==='Website'?'globe':'terminal'}/>{option}</button>)}
      </div>}
      {project&&<h2 key={mode} className="source-name">{mode==='Files'?'Inspect project files':mode==='GitHub'?'Review a repository':'Check a website'}</h2>}
      {remote?<><label>{mode==='GitHub'?'Public GitHub repository':'Website URL'}
        <input type="text" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={2048} value={address} disabled={busy} placeholder={mode==='GitHub'?'owner/repository':'https://example.com'} onChange={e=>{reset();allow(false);setAddress(e.target.value)}}/>
        <small>{mode==='GitHub'?'Only conflict markers are checked for most languages. Extra checks cover HTML, JSON, CSS and Markdown links and skill metadata. Up to 2 MB per text file. No build or tests run.':'Sends the URL to Mtool for an HTTPS scan of up to 30 pages or 40 seconds. No scripts or forms run. Avoid private links.'}</small></label>
        {mode==='Website'&&<><label className="site-consent"><input type="checkbox" disabled={busy} checked={permission} onChange={e=>allow(e.target.checked)}/>I have permission to check this page</label>
        {route==='projects'&&<a className="paste-option" href="?site&paste">Paste HTML instead</a>}</>}</>:
      route==='projects'?<label className="file-drop"><DisclosureIcon name="folder"/><strong>{files.length?files.length+' files selected':'Choose project files'}</strong><input aria-label="Project files" type="file" multiple disabled={busy} accept=".html,.htm,.json,.js,.ts,.tsx,.jsx,.css,.py,.txt" onChange={e=>{reset();setFiles(Array.from(e.target.files??[]))}}/><small>{files.length?files.slice(0,3).map(f=>f.name).join(', '):'HTML, JSON, code or text · 20 files, 500 KB each'}</small></label>:
        <label>{route==='trace'?'Expected response':route==='tools'?'JSON input':'HTML source'}<textarea spellCheck={false} maxLength={500000} value={left} onChange={e=>{reset();edit(e.target.value)}}/></label>}
      {route==='trace'&&<label>Actual response<textarea spellCheck={false} maxLength={500000} value={right} onChange={e=>{reset();compare(e.target.value)}}/></label>}
      <button className="primary" onClick={run} disabled={busy||(remote?!address.trim()||(mode==='Website'&&!permission):route==='projects'?!files.length:!left.trim()||(route==='trace'&&!right.trim()))}>
        {busy?'Reading…':mode==='GitHub'?'Inspect repository':mode==='Website'?'Check website':route==='site'?'Check markup':route==='projects'?'Inspect files':route==='trace'?'Compare responses':'Format JSON'}</button>
      {busy&&remote&&<div className="scan-progress"><progress aria-label="Scan running"/><p role="status">{progress}</p><button onClick={()=>active.current?.abort()}>Stop scan</button></div>}
      {error&&<p role="alert">{error}</p>}
    </div></section>
    {result&&<section role="status"><h2>{result.summary}</h2>{output&&<pre>{output}</pre>}{result.issues.map((s,i)=><p key={i}>{s}</p>)}<a href="?activity">View activity</a></section>}</>;
  if(project)return <div className="workbench trace desk browser-desk hosted-projects">
    <a className="skip-link" href="#main">Skip to content</a><Header/>
    <main id="main"><div className="project-hub">
      <ProjectTitle/>
      <div className="hub-layout">
        <div className="project-inputs">{form}</div>
        <Robot task={mode}/>
        <aside className="previous-reviews">
          <div className="recent-heading"><h2>Recent reports</h2><a href="?activity">View activity</a></div>
          {rows.length?<div className="recent-grid">{rows.slice(0,3).map(r=><details className="compact-report" key={r.time}>
            <summary>{r.summary}</summary><small>{new Date(r.time).toLocaleString()}</small>
            {r.issues.map((s,i)=><p key={i}>{s}</p>)}</details>)}</div>:<p>Run your first check to see its summary here. Reports stay in this browser tab.</p>}
        </aside>
      </div>
    </div></main>
  </div>;
  return <div className="workbench browser-desk"><Header/><main id="main">
    <span className="journey">Browser workspace</span>
    <h1><DisclosureIcon name={icon}/>{title}</h1><p>{description}</p>
    {history ? <>
      {!visible.length&&<section><h2>{rows.length?'No recorded issues':'No checks in this tab yet'}</h2><a href="?projects">Inspect project files</a></section>}
      {visible.map(r=><section key={r.time}><small>{screens[r.route][0]} · {new Date(r.time).toLocaleString()}</small><h2>{r.summary}</h2>
        {r.issues.map((s,i)=><p key={i}>{s}</p>)}<a href={'?'+r.route}>Run again</a></section>)}
    </>:route==='recipes'?<nav>{(['site','trace','tools','projects'] as const).map(k=><a key={k} href={'?'+k}>
      <DisclosureIcon name={screens[k][2]}/><strong>{screens[k][0]}</strong><span>{screens[k][1]}</span></a>)}</nav>:
    form}
  </main></div>
}
