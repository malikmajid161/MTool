import {useId,useState,type ReactNode} from 'react';
import type {ExaminedProblem} from '../../contracts/examination';
import type {HealthProblem} from '../../contracts/health';
import {post} from './api';
import {planFor} from './FileHelp';
import {preview,starterTask} from './repairPreview';
import {ThemeOutcome} from './ThemeGuide';
import {manualReason} from './RequestHelp';
import './fix-it.css';

/** A change as text, with added and removed lines marked by sign and color. */
export function Diff({text,label='Proposed change'}:{text:string;label?:string}) {
  return <pre className="fix-diff" dir="ltr" aria-label={label} tabIndex={0}>{text.split('\n').map((line,i)=>
    <span key={i} data-line={/^(---|\+\+\+|@@)/.test(line)?'head':line[0]==='+'?'add':line[0]==='-'?'cut':undefined}>{line+'\n'}</span>)}</pre>;
}

/** What to do when Mtool has no proven change. It says why, and never shows an untested guess as a fix. */
export function ByHand({item,location,reason,again,more}:{item:HealthProblem;location?:ReactNode;reason:string;again:ReactNode;more?:ReactNode}) {
  const decision=manualReason(item);
  return <div className="by-hand">
    <strong>Mtool does not change this by itself</strong>
    <p>{reason}</p>
    {!decision.startsWith('This report has no tested')&&<p>{decision}</p>}
    {more}
    <ol className="hand-fix">
      <li><b>Open the place.</b> {location??'This finding has no single file. Use the evidence below.'}</li>
      <li><b>Make the change.</b> {item.fix}</li>
      <li><b>Check again.</b> The finding disappears only when the check no longer sees it.<div>{again}</div></li>
    </ol>
  </div>;
}

type Proof=import('../../contracts/examination').BehaviorProof;
export function Outcome({proof}:{proof?:Proof}){
  if(proof?.status==='verified' && Array.isArray(proof.checks) && proof.checks.length)
    return <strong>Behavior verified · {proof.checks.join(', ')}</strong>;
  return <strong>{proof?.status==='failed'?'Change applied. Behavior check failed.':'Change applied. Functionality unverified.'}</strong>;
}
interface Applied {behavior?:Proof;status:string;message:string;folder?:string}
type State={at:'ready'}|{at:'busy';undo?:boolean}|{at:'fixed';behavior?:Proof;message:string;folder?:string;report?:string}|{at:'kept';message:string}|{at:'error';message:string}|{at:'undone';message:string};
const text=(x:unknown)=>typeof x==='string'?x:'';

/** One suggestion that can be used: read the tested change, approve it, and see what the check says afterwards. */
export function FixIt({id,folder,item,disabled,open,checkCopy,recheck}:{
  id:string;folder:string;item:ExaminedProblem;disabled?:boolean;
  open:(id:string,message?:string)=>void;checkCopy:(folder:string)=>void;recheck:()=>void;
}) {
  const [state,set]=useState<State>({at:'ready'});
  const [copy,setCopy]=useState(true);
  const place=useId(),plan=planFor(item);
  if(!plan)return null;
  const full=preview(plan.diff);
  const stated=item.preview?.status==='ready'&&!item.preview.diff?item.preview:undefined;
  const header=/^\+ create (.+) \(\d+ lines\)\n\n/.exec(plan.diff);
  if(stated&&(!header||header[1]!==stated.file||typeof stated.content!=='string'||!stated.content.trim()||plan.diff.slice(header[0].length)!==stated.content))
    return <p role="alert">The preview differs from the tested change. Recheck this folder before approval.</p>;
  if(!full)return <p role="status">Full preview unavailable. Approval disabled. Recheck this folder.</p>;
  const task = header && starterTask(header[1]);
  const root='/api/examinations/'+encodeURIComponent(id)+'/problems/'+encodeURIComponent(item.id);
  async function apply() {
    set({at:'busy'});
    try {
      const r=await post<{examination_id?:string;folder?:string;applied?:Applied}&Partial<Applied>>(root+'/apply',{plan_id:plan!.plan_id,into_new_folder:copy});
      const result=r.applied??(r as Applied);
      if(result.status==='applied'){
        const made=text(result.folder);
        set({at:'fixed',behavior:result.behavior,message:result.behavior?.message || 'No behavior evidence was recorded.',...(made&&made!==folder&&{folder:made}),...((!copy||(!!made&&r.folder===made))&&r.examination_id&&/^[\w-]+$/.test(r.examination_id)&&r.examination_id!==id&&{report:r.examination_id})});
      } else if(result.status==='rolled_back')set({at:'kept',message:text(result.message)});
      else set({at:'error',message:text(result.message)||'Mtool received no result for this change. Check the project before you try again.'});
    } catch(e) {set({at:'error',message:(e as Error).message})}
  }
  async function undo(made?:string) {
    const before=state;set({at:'busy',undo:true});
    try {
      const r=await post<Applied>(root+'/undo',made?{folder:made}:{});
      set(r.status==='undone'?{at:'undone',message:text(r.message)}:{at:'error',message:text(r.message)});
    } catch(e) {set(before.at==='fixed'?{...before,message:before.message+' Undo did not work: '+(e as Error).message}:{at:'error',message:(e as Error).message})}
  }
  return <div className="fix-it" data-state={state.at}>
    <strong className="copy-proof">{task ? 'Starter file · Delivery check only' : 'Tested in a copy'}</strong>
    {task && <p>{task}</p>}
    <Diff text={full}/>
    <p>{plan.retest}</p>
    {!task && <p>Functionality is unverified until a project acceptance check fails before the change and passes afterwards.</p>}
    <ThemeOutcome item={item}/>
    {state.at==='ready'&&<>
      <fieldset className="fix-where"><legend>Where should Mtool make this change?</legend>
        <label><input type="radio" name={place} checked={copy} onChange={()=>setCopy(true)}/><span>In a new copy<small>Mtool creates <code>{folder}-mtool-fixes</code>, with a number if that name is taken. Your folder stays as it is.</small></span></label>
        <label><input type="radio" name={place} checked={!copy} onChange={()=>setCopy(false)}/><span>In my project<small>Mtool changes <code>{folder}</code>. You can undo it here.</small></span></label>
      </fieldset>
      <button type="button" className="primary" disabled={disabled} onClick={()=>void apply()}>Approve and fix</button>
    </>}
    {state.at==='busy'&&<p role="status" className="fix-busy"><span className="connected-spin" aria-hidden="true"/>{state.undo?'Putting the original back…':'Making the change and running the check again…'}</p>}
    {state.at==='fixed'&&<div role="status" className="fix-result" data-result={state.behavior?.status==='verified' && state.behavior.checks?.length ? "fixed" : "pending"}>
      {task && <strong>Starter created. The delivery check passed for this file.</strong>}
      <Outcome proof={state.behavior}/>
      <p>{state.message}</p>
      <div>
        {state.report?<button type="button" className="primary" onClick={()=>open(state.report!,state.message)}>Open the new report</button>
          :state.folder?<button type="button" className="primary" disabled={disabled} onClick={()=>checkCopy(state.folder!)}>Check changed copy</button>
          :<button type="button" disabled={disabled} onClick={recheck}>Check again</button>}
        <button type="button" onClick={()=>void undo(state.folder)}>{state.folder?'Undo and remove the copy':'Undo'}</button>
      </div>
    </div>}
    {state.at==='kept'&&<div role="alert" className="fix-result" data-result="kept"><strong>Not fixed. Your original file is unchanged.</strong><p>{state.message}</p><div><button type="button" disabled={disabled} onClick={recheck}>Check again</button></div></div>}
    {state.at==='error'&&<div role="alert" className="fix-result" data-result="kept"><strong>The change was not confirmed.</strong><p>{state.message}</p><div><button type="button" disabled={disabled} onClick={recheck}>Check again</button></div></div>}
    {state.at==='undone'&&<div role="status" className="fix-result"><strong>Undone.</strong><p>{state.message}</p><div><button type="button" onClick={()=>set({at:'ready'})}>Show the approval again</button></div></div>}
  </div>;
}
