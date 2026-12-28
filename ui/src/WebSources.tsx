import {useEffect,useState} from 'react';
import {DisclosureIcon} from './DisclosureIcon';
import {rank,synthesize} from './retrieve';

export function extractPage(html:string){
  const template=document.createElement('template');
  template.innerHTML=html;
  const root=template.content;
  root.querySelectorAll('script,style,iframe,object,embed,svg,noscript,form,[hidden],template').forEach(n=>n.remove());
  const parts=Array.from(root.querySelectorAll('title,h1,h2,h3,h4,p,li,td,blockquote'))
    .map(n=>n.textContent?.replace(/\s+/g,' ').trim()).filter(Boolean);
  return (parts.length?parts.join('\n'):root.textContent??'').slice(0,80000);
}

export function LocalAnswer({question,evidence,manual=false}:{manual?:boolean;question:string;evidence:string[]}){
  const [answer,set]=useState('');
  const [refs,setRefs]=useState<{line:number;text:string}[]>([]);
  const key=JSON.stringify(evidence);
  useEffect(()=>{
    const c=new AbortController();
    const timeout=setTimeout(()=>c.abort(),15000);
    set('');
    setRefs([]);
    void synthesize(question,JSON.parse(key),c.signal,manual,setRefs).then(v=>{if(v&&!c.signal.aborted)set(v)})
      .catch(()=>{}).finally(()=>clearTimeout(timeout));
    return ()=>{clearTimeout(timeout);c.abort()};
  },[key,question,manual]);
  return answer?<div className="local-answer"><strong>On-device summary</strong><p>{answer}</p>{refs.map(r=><details key={r.line}><summary>README · line {r.line}</summary>{r.text}</details>)}</div>:null;
}

export function WebSources(){
  const [q,edit]=useState('');
  const [doc,set]=useState('');
  const [name,source]=useState('');
  const [error,fail]=useState('');
  const [sites,save]=useState<{title:string;url:string;href:string}[]>([]);
  const [busy,loading]=useState(false);
  async function load(){
    loading(true);fail('');
    try{
      const rows=await (await fetch('/api/site-checks')).json();
      const reports=await Promise.all(rows.filter((r:{site_check_id:string;status:string})=>r.status==='finished'&&/^[\w-]+$/.test(r.site_check_id))
        .slice(0,3).map(async(r:{site_check_id:string})=>{
          const id=r.site_check_id;
          const report=await(await fetch('/api/site-checks/'+id)).json();
          if(report.site_check_id!==id)throw Error();
          return report.pages.filter((p:{title:string;url:string})=>typeof p.title==='string'&&typeof p.url==='string')
            .map((p:{title:string;url:string})=>({title:p.title,url:p.url,href:'?site='+id}));
        }));
      save(reports.flat());
      if(!reports.flat().length)fail('No saved pages yet.');
    }catch{fail('Could not load saved pages.')}finally{loading(false)}
  }
  const rows=doc.split('\n').filter(Boolean);
  const excerpts=q.trim()?rank(q,rows).slice(0,4).map(i=>rows[i]):rows.slice(0,4);
  return <div className="web-sources">
    <section><label><strong><DisclosureIcon name="inspect"/>Google search</strong><input type="search" value={q} placeholder="Search a topic" onChange={e=>edit(e.target.value)} maxLength={180}/></label>
    {q.trim() && <a href={'https://www.google.com/search?q='+encodeURIComponent(q.trim())} target="_blank" rel="noopener noreferrer">Search Google in a new tab â†—</a>}
    <small>Search opens in a new tab when you click.</small></section>
    <section><label><strong><DisclosureIcon name="folder"/>Saved HTML</strong><input type="file" accept=".htm,.html,text/html" onChange={async e=>{
      const file=e.target.files?.[0];set('');source('');fail('');
      if(!file)return;
      if(file.size>2000000)return fail('Choose a file under 2 MB.');
      try{const text=extractPage(await file.text());set(text);source(file.name);if(!text)fail('No readable text found.')}catch{fail('Could not read that file.')}
    }}/></label>
    <small>Read on this device &middot; Up to 2 MB</small></section>
    {doc && <section><strong>{name}</strong>
      {!excerpts.length && <p>No matching passages.</p>}
      {q.trim() && <LocalAnswer question={q} evidence={excerpts}/>}
      {excerpts.map((s,i)=><p key={i}>{s.slice(0,650)}</p>)}</section>}
    <section><strong><DisclosureIcon name="globe"/>Website checks</strong><button disabled={busy} onClick={load}>{busy?'Readingâ€¦':'Read latest 3 website reports'}</button>
    <a href="?site">Check an authorized website</a></section>
    {error && <p role="status">{error}</p>}
    {sites.filter(p=>(p.title+' '+p.url).toLowerCase().includes(q.trim().toLowerCase())).map((p,i)=>
      <a key={i} href={p.href}>{p.title || p.url}</a>)}
  </div>;
}
