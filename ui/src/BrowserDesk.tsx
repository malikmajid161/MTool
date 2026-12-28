import {useState} from 'react';
import {Header} from './Header';
import {Welcome} from './Welcome';
import {DisclosureIcon} from './DisclosureIcon';
import './browser-desk.css';

const screens={
 projects:['Projects','Inspect up to 20 files from this device. HTML and JSON get structural checks. Code files get line counts and a merge marker check.','folder'],
 site:['Website check','Paste page source to inspect titles, headings, viewport and image descriptions. This does not crawl a live URL.','globe'],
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
  if(!root.querySelector('h1'))issues.push('No top-level heading found.');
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
  const [files,setFiles]=useState<File[]>([]);
  const history=route==='activity'||route==='investigation';
  const visible=route==='investigation'?rows.filter(row=>row.issues.length):rows;
  function reset(){fail('');show('');report(undefined)}
  async function run(){
    reset();setBusy(true);
    try{
      const issues:string[]=[];
      let summary='';
      if(route==='projects'){
        if(!files.length||files.length>20||files.some(f=>f.size>500000))throw Error('Select 1–20 files, up to 500 KB each.');
        const lines=[];
        for(const [i,file] of files.entries()){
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
        summary=files.length+' files inspected';show(lines.join('\n'));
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
      const entry={route,time:Date.now(),summary,issues};
      report(entry);
      const next=[entry,...rows].slice(0,30);save(next);
      try{sessionStorage.setItem(storageKey,JSON.stringify(next))}catch{fail('This browser blocked history storage.')}
    }catch(e){fail(e instanceof Error?e.message:'Could not read this input.')}
    finally{setBusy(false)}
  }
  return <div className="workbench browser-desk"><Header/><main id="main">
    <span className="journey">Browser workspace</span>
    <h1><DisclosureIcon name={icon}/>{title}</h1><p>{description}</p>
    {history ? <>
      {!visible.length&&<section><h2>{rows.length?'No recorded issues':'No checks in this tab yet'}</h2><a href="?projects">Inspect project files</a></section>}
      {visible.map(r=><section key={r.time}><small>{screens[r.route][0]} · {new Date(r.time).toLocaleString()}</small><h2>{r.summary}</h2>
        {r.issues.map((s,i)=><p key={i}>{s}</p>)}<a href={'?'+r.route}>Run again</a></section>)}
    </>:route==='recipes'?<nav>{(['site','trace','tools','projects'] as const).map(k=><a key={k} href={'?'+k}>
      <DisclosureIcon name={screens[k][2]}/><strong>{screens[k][0]}</strong><span>{screens[k][1]}</span></a>)}</nav>:
    <><section>
      {route==='projects'?<label>Project files<input type="file" multiple disabled={busy} accept=".html,.htm,.json,.js,.ts,.tsx,.jsx,.css,.py,.txt" onChange={e=>{reset();setFiles(Array.from(e.target.files??[]))}}/><small>Up to 500 KB per file</small></label>:
        <label>{route==='trace'?'Expected response':route==='tools'?'JSON input':'HTML source'}<textarea spellCheck={false} maxLength={500000} value={left} onChange={e=>{reset();edit(e.target.value)}}/></label>}
      {route==='trace'&&<label>Actual response<textarea spellCheck={false} maxLength={500000} value={right} onChange={e=>{reset();compare(e.target.value)}}/></label>}
      <button className="primary" onClick={run} disabled={busy||(route==='projects'?!files.length:!left.trim()||(route==='trace'&&!right.trim()))}>
        {busy?'Reading…':route==='site'?'Check markup':route==='projects'?'Inspect files':route==='trace'?'Compare responses':'Format JSON'}</button>
      {error&&<p role="alert">{error}</p>}
    </section>
    {result&&<section role="status"><h2>{result.summary}</h2>{output&&<pre>{output}</pre>}{result.issues.map((s,i)=><p key={i}>{s}</p>)}<a href="?activity">View activity</a></section>}</>}
  </main></div>
}
