import {useRef,useState} from 'react';

type Picker = (options:object)=>Promise<FileSystemFileHandle[]>;
type Plan = {file:FileSystemFileHandle;before:string;after:string;patch:string;id:string};

// Compact majid-ui-skill rules. Keep the existing colors, content and behavior.
export function proposeLayout(html:string){
  if(!/<\/head\s*>/i.test(html)||!/<body\b/i.test(html)||/data-mtool-layout|<script\b|<link\b[^>]*stylesheet|@import|<iframe\b|<base\b|<meta\b[^>]*http-equiv/i.test(html))
    throw Error('Choose a standalone HTML page with inline styles, no scripts or frames, and no previous Mtool layout patch.');
  const root=document.createElement('template');
  root.innerHTML=html;
  const has=(s:string)=>root.content.querySelector(s);
  const rules=['body { line-height: 1.55; overflow-wrap: anywhere; }',
    ':focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }'];
  if(has('main'))rules.push('main { box-sizing: border-box; max-width: 72rem; margin-inline: auto; padding: clamp(16px, 4vw, 48px); }');
  if(has('p'))rules.push('p { max-width: 68ch; }');
  if(has('img,video'))rules.push('img, video { max-width: 100%; height: auto; }');
  if(has('button,input,select,textarea'))rules.push('button, input:not([type]), input:is([type=text],[type=email],[type=search],[type=password]), select, textarea { box-sizing: border-box; max-width: 100%; min-height: 44px; padding: 8px 12px; border-radius: 10px; font: inherit; }');
  if(has('h1'))rules.push('h1 { font-size: clamp(1.75rem, 4vw, 3rem); line-height: 1.15; }');
  if(has('pre'))rules.push('pre { max-width: 100%; overflow-x: auto; }');
  if(has('nav'))rules.push('@media (max-width: 640px) { nav { display: flex; flex-wrap: wrap; gap: 12px; } }');
  const patch=['',...(!/<meta\b[^>]*viewport/i.test(html)?['<meta name="viewport" content="width=device-width, initial-scale=1">']:[]),'<style data-mtool-layout>',...rules,'</style>',''].join(html.includes('\r\n')?'\r\n':'\n');
  if([...html.matchAll(/<\/head\s*>/gi)].length!==1)throw Error('A single closing head tag is required.');
  return {patch,after:html.replace(/<\/head\s*>/i,m=>patch+m)};
}

async function read(file:FileSystemFileHandle){
  const f=await file.getFile();
  if(!/\.html?$/i.test(f.name)||f.size>1000000)throw Error('Choose a UTF-8 HTML file under 1 MB.');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer());
}
async function write(file:FileSystemFileHandle,expected:string,value:string){
  const stream=await file.createWritable();
  try{
    if(await read(file)!==expected)throw Error('File changed. Reopen the file to review a fresh plan.');
    await stream.write(new TextEncoder().encode(value));
    await stream.close();
  }catch(e){await stream.abort().catch(()=>{});throw e}
}
function safePage(html:string){
  const template=document.createElement('template');
  template.innerHTML=html;
  template.content.querySelectorAll('meta,link,base,script,iframe,frame,object,embed,svg,math,template').forEach(n=>n.remove());
  for(const node of template.content.querySelectorAll('*')){
    for(const a of Array.from(node.attributes))if(/^(on|href|src|action|formaction|poster|background|data$)/i.test(a.name))node.removeAttribute(a.name);
  }
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'">'+template.innerHTML;
}
async function measure(text:string,width:number){
  const frame=document.createElement('iframe');
  frame.sandbox.add('allow-same-origin');
  frame.style.cssText='position:fixed;visibility:hidden;border:0;height:740px;width:'+width+'px;left:-5000px';
  try{
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Layout check timed out.')),4000);
      frame.onload=()=>{clearTimeout(timer);resolve()};
      frame.srcdoc=safePage(text);
      document.body.append(frame);
    });
    const doc=frame.contentDocument!;
    return {width,overflow:Math.max(0,doc.documentElement.scrollWidth-width),small:[...doc.querySelectorAll('button,input,select,textarea')].filter(n=>{const h=n.getBoundingClientRect().height;return h>0&&h<44}).length};
  }finally{frame.remove()}
}
const checks=(s:string)=>Promise.all([360,1280].map(w=>measure(s,w)));
type Metrics=Awaited<ReturnType<typeof checks>>;
export function LayoutReview(){
  const dialog=useRef<HTMLDialogElement>(null);
  const [plan,set]=useState<Plan>();
  const [metrics,record]=useState<Metrics>();
  const [busy,lock]=useState(false);
  const [applied,mark]=useState(false);
  const [message,say]=useState('');
  const [width,size]=useState(360);
  async function run(task:()=>Promise<void>){
    lock(true);say('');
    try{await task()}catch(e){say(e instanceof Error?e.message:'Could not complete the operation.')}finally{lock(false)}
  }
  async function pick(){
    const picker=(window as Window & {showOpenFilePicker?:Picker}).showOpenFilePicker;
    if(!picker)throw Error('Open Mtool in desktop Chrome or Edge to choose a file.');
    const [file]=await picker.call(window,{types:[{description:'Standalone HTML',accept:{'text/html':['.html','.htm']}}]});
    const before=await read(file);
    const {patch,after}=proposeLayout(before);
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([file.name,before,patch])));
    const id=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    record(await checks(before));set({file,before,after,patch,id});
  }
  async function apply(p:Plan){
    const baseline=metrics;
    if(!baseline)return;
    await write(p.file,p.before,p.after);
    mark(true);record(undefined);
    try{
      const saved=await read(p.file);
      if(saved!==p.after)throw Error('Unexpected file contents.');
      const results=await checks(saved);
      if(results.some((r,i)=>r.overflow>baseline[i].overflow||r.small>baseline[i].small))throw Error('Layout regression.');
      record(results);say('Saved text matches the plan. Mobile and desktop checks ran again.');
    }catch{
      say('Checks failed. Restoring original…');
      try{await undo(p);say('Checks failed. Original restored.')}catch{say('Could not safely restore. Check the file before continuing.')}
    }
  }
  async function undo(p:Plan){
    await write(p.file,p.after,p.before);
    if(await read(p.file)!==p.before)throw Error('Could not confirm restore.');
    mark(false);record(await checks(p.before));say('Original restored.');
  }
  return <>
    <button onClick={()=>dialog.current?.showModal()}>Preview UI changes</button>
    <dialog className="layout-review" aria-label="UI review" ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}}>
      <header><strong>UI review</strong><button disabled={busy} onClick={()=>dialog.current?.close()}>Close</button></header>
      <p>Standalone HTML · Local rules · No AI tokens</p>
      <p>Preview excludes scripts and external assets. Keep this chat open for Undo.</p>
      {!applied&&<button disabled={busy} onClick={()=>run(pick)}>Choose HTML file</button>}
      {plan&&<>
        <h3>{plan.file.name}</h3>
        {[360,1280].map(w=><button key={w} aria-pressed={width===w} onClick={()=>size(w)}>{w}px</button>)}
        <div className="layout-pair">{[plan.before,plan.after].map((s,i)=><section key={i}><strong>{i?'Proposed':'Original'}</strong>
          <div><iframe title={i?'Proposed':'Original'} sandbox="" style={{width}} srcDoc={safePage(s)}/></div></section>)}</div>
        <p>Insert immediately before &lt;/head&gt; · Plan {plan.id.slice(0,12)}</p>
        <pre>{plan.patch}</pre>
        {metrics?.map(m=><div key={m.width}>{applied?'Saved':'Original'} · {m.width}px · {m.overflow}px overflow · {m.small} controls under 44px</div>)}
        <button className="primary" disabled={busy} onClick={()=>run(()=>applied?undo(plan):apply(plan))}>{applied?'Undo change':'Approve, apply and check'}</button>
      </>}
      <div role="status">{busy?'Working…':message}</div>
    </dialog>
  </>;
}
