import {useState} from 'react';
type SetupPlan={plan_id:string;folder:string;note:string;files:{path:string;content:string}[];dev_dependencies:Record<string,string>;scripts:Record<string,string>;install:string[];check:string[]};
import {post} from './api';
export function ToolchainSetup({id,area}:{id:string;area:'types'|'lint'}){
 const [folder,setFolder]=useState(''),[plan,setPlan]=useState<SetupPlan>(),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[output,setOutput]=useState('');
 async function run(work:()=>Promise<void>){setBusy(true);setMessage('');try{await work()}catch{setPlan(undefined);setMessage('Could not complete setup. Check the folder, existing configuration and other active jobs before reviewing a fresh plan.')}finally{setBusy(false)}}
 const base='/api/health-reviews/'+encodeURIComponent(id)+'/setup-plans';
 return <details className="local-tool"><summary>Set up {area==='types'?'TypeScript':'ESLint'}</summary>
 <p>Choose the local checkout to change. This will not change the GitHub repository.</p>
 <label>Local checkout folder<input disabled={busy} value={folder} onChange={e=>{setFolder(e.target.value);setPlan(undefined);setMessage('');setOutput('')}} placeholder="Full path to your project"/></label>
 <button disabled={busy||!folder.trim()} onClick={()=>run(async()=>{const p=await post<SetupPlan>(base,{folder:folder.trim(),area});if(!p||typeof p.plan_id!=='string'||typeof p.folder!=='string'||!Array.isArray(p.files)||!Array.isArray(p.install)||!Array.isArray(p.check)||!p.dev_dependencies||!p.scripts)throw Error();setPlan(p)})}>{busy?'Working…':'Review setup plan'}</button>
 {plan&&<section aria-label="Exact setup plan"><h3>Review changes to {plan.folder}</h3><p>{plan.note}</p>
 {plan.files.map(f=><div key={f.path}><strong>Create {f.path}</strong><pre>{f.content}</pre></div>)}
 <h4>Development dependencies</h4><pre>{JSON.stringify(plan.dev_dependencies,null,2)}</pre>
 <h4>Scripts to add if absent</h4><pre>{JSON.stringify(plan.scripts,null,2)}</pre>
 <h4>Install command</h4><pre>{plan.install.join(' ')}</pre><h4>Check command</h4><pre>{plan.check.join(' ')}</pre>
 <p>Approval writes these changes and executes the commands in this folder.</p>
 <button disabled={busy} onClick={()=>run(async()=>{
 const approved=plan;setPlan(undefined);
 const result=await post<{status:string;message:string;check_output?:string}>(base+'/'+encodeURIComponent(approved.plan_id)+'/apply',{folder:approved.folder});
 if(!['done','rolled_back','refused'].includes(result.status)||typeof result.message!=='string')throw Error();
 setMessage(result.status+' · '+result.message);setOutput(typeof result.check_output==='string'?result.check_output:'');
 })}>Approve setup and run check</button></section>}
 {message&&<p role="status">{message}</p>}{output&&<pre>{output}</pre>}
 </details>
}

