import { DisclosureIcon } from './DisclosureIcon';
import {useState} from 'react';
import {post} from './api';
type Candidate={path:string;why:string;bytes:number;age_days:number|null;protected:boolean;protected_reason?:string};
type Plan={plan_id:string;candidates:Candidate[];note:string};
type Entry={plan_id:string;original:string};
type Outcome={moved?:string[];restored?:string[];skipped:{path:string;reason:string}[]};
export function Cleanup({folder}:{folder:string}){
 const [plan,setPlan]=useState<Plan>(),[trash,setTrash]=useState<Entry[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(false),[messages,setMessages]=useState<string[]>([]);
 async function run(action:()=>Promise<void>){setBusy(true);setError(false);try{await action()}catch{setPlan(undefined);setError(true)}finally{setBusy(false)}}
 async function refreshTrash(){
 const t=await post<{trash:Entry[]}>('/api/cleanup/trash',{folder});
 if(!Array.isArray(t.trash)||!t.trash.every(e=>typeof e.original==='string'&&typeof e.plan_id==='string'))throw Error();
 setTrash(t.trash);
 }
 async function move(path:string,id:string,restore=false){
 const result=await post<Outcome>('/api/cleanup/'+(restore?'restore':'apply'),{folder,plan_id:id,paths:[path]});
 const done=restore?result.restored:result.moved;
 if(!Array.isArray(done)||!done.every(p=>typeof p==='string')||!Array.isArray(result.skipped)||!result.skipped.every(s=>typeof s.path==='string'&&typeof s.reason==='string'))throw Error();
 setMessages([...done.map(p=>(restore?'Restored: ':'Moved to trash: ')+p),...result.skipped.map(s=>s.path+': '+s.reason)]);
 setPlan(undefined);
 await refreshTrash();
 }
 return <details className="local-tool"><summary><DisclosureIcon name="cleanup"/>Review cleanup and restore files</summary>
 <p>Review one file at a time. Approval moves that file into .mtool-trash inside this project. Restore puts it back if its original path is free.</p>
 <code>{folder}</code>
 <fieldset disabled={busy}>
 <button type="button" onClick={()=>run(async()=>{
 const p=await post<Plan>('/api/cleanup/plan',{folder});
 if(typeof p.plan_id!=='string'||typeof p.note!=='string'||!Array.isArray(p.candidates)||!p.candidates.every(c=>typeof c.path==='string'&&typeof c.why==='string'&&typeof c.protected==='boolean'&&Number.isFinite(c.bytes)))throw Error();
 setPlan(p);setMessages([]);await refreshTrash();
 })}>{busy?'Working…':'Review cleanup'}</button>
 <button type="button" onClick={()=>run(refreshTrash)}>Show recoverable files</button>
 {plan&&<><p>{plan.note}</p>{plan.candidates.map(c=><div className="tool-row" key={c.path}>
 <strong>{c.path}</strong><p>{c.why} · {c.bytes} bytes · {c.age_days===null?'Age unknown':c.age_days+' days since modified'}</p>
 {c.protected?<p>{c.protected_reason||'Protected file'}</p>:<><p>Move this exact file to this project’s trash.</p><button type="button" onClick={()=>run(()=>move(c.path,plan.plan_id))}>Approve move to trash</button></>}
 </div>)}</>}
 {trash.map(t=><div className="tool-row" key={t.plan_id+t.original}><code>{t.original}</code><p>Return to the original path in {folder}.</p><button type="button" onClick={()=>run(()=>move(t.original,t.plan_id,true))}>Restore file</button></div>)}
 </fieldset>
 {messages.map((m,i)=><p role="status" key={i}>{m}</p>)}
 {error&&<p role="alert">Cleanup could not complete. Review a fresh plan and check recoverable files before retrying.</p>}
 </details>
}
