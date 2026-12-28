import {useRef,useState} from 'react';
import {post} from './api';
import {rememberRun} from './RunReturn';
import {repository} from './RepositorySetup';
export function RunRepositoryReview({project,onStarted}:{project:string;onStarted?:(id:string)=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(false),[review,setReview]=useState('');
 const name=repository('https://github.com/'+project);
 if(!name)return null;
 return <div className="local-tool">
 <h3>Include checks that need to run code</h3>
 <p>Types, lint and tests may need the repository’s tools. Review the permission before starting another check.</p>
 <button type="button" disabled={busy} onClick={()=>dialog.current?.showModal()}>Allow runtime checks</button>
 <dialog ref={dialog} aria-labelledby="runtime-permission-title" onCancel={event=>{if(busy)event.preventDefault()}}>
 <h2 id="runtime-permission-title">Run this repository’s code?</h2>
 <p><code>https://github.com/{name}</code></p>
 <p>Mtool will download a fresh copy and may run its configured tools and tests. Repository scripts can execute commands. Continue only if you trust this repository.</p>
 <p>Checks can still be blocked if their tools or dependencies are unavailable. Review the new report for actual coverage.</p>
 <div className="runtime-actions">
 <button type="button" autoFocus disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
 <button type="button" disabled={busy} onClick={async()=>{
 setBusy(true);setError(false);
 try{
 const result=await post<{review_id:string}>('/api/health-reviews',{repository:'https://github.com/'+name,allow_runs:true});
 if(typeof result.review_id!=='string'||!/^[\w-]+$/.test(result.review_id))throw Error();
 rememberRun('review',result.review_id);
 setReview(result.review_id);dialog.current?.close();onStarted?.(result.review_id);
 }catch{setError(true)}finally{setBusy(false)}
 }}>{busy?'Starting checks…':'Approve and run checks'}</button>
 </div>
 {error&&<p role="alert">Could not start checks. Check the backend and other active jobs, then retry.</p>}
 </dialog>
 {review&&<p role="status"><a href={'?review='+encodeURIComponent(review)}>Open runtime report</a></p>}
 </div>
}

