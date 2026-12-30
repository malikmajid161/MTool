import {ReportFlow} from './ReportStatus';
import { ThemeGuide, themeStorageFailure } from './ThemeGuide';
import { Location } from './ReportDetails';
import { RequestHelp, failedRequest, manualReason } from './RequestHelp';
import { useEffect, useState } from 'react';
import type { Examination } from '../../contracts/examination';
import { preview } from './repairPreview';
import { FileHelp, planFor } from './FileHelp';
import { request } from './api';
export function FolderFixes({
  data,
  pending,
  action,
  open,
  recheck,
  checkCopy,
  prepare,
  target,
}: {
  data: Examination;
  target?: {report:string;problem:string};
  pending: boolean;
  action: (work: () => Promise<void>) => Promise<void>;
  open: (id: string, message?: string) => void;
  prepare: () => Promise<void>;
  checkCopy: (folder:string)=>Promise<void>;
  recheck: () => Promise<void>;
}) {
  const [texts,setTexts]=useState<Record<string,string|null>>({});
  useEffect(()=>{
    let active=true;
    for(const item of data.problems){
      const plan=planFor(item);
      if(!plan || !/^\+ create .* \(\d+ lines\)$/.test(plan.diff)) continue;
      const key=JSON.stringify([data.folder,plan.plan_id,plan.diff]);
      void preview(plan.diff,plan.plan_id,data.folder).catch(()=>null).then(text=>{
        if(active) setTexts(old=>({...old,[key]:text}));
      });
    }
    return ()=>{active=false};
  },[data]);
  const [guide, showGuide] = useState(() => location.hash === '#fix-checklist');
  useEffect(() => {
    if (data.status === 'finished' && location.hash === '#fix-checklist')
      document.getElementById('fix-checklist')?.scrollIntoView?.({block:'start'});
  }, [data.status]);
  const [choice, choose] = useState('');
  const [manual, showManual] = useState(false);
  const [copy,setCopy]=useState('');
  const [attempt, setAttempt] = useState('');
  const [intoNewFolder, setIntoNewFolder] = useState(true);
  const id = data.examination_id;
  useEffect(()=>{
    if(target?.report!==id)return;
    showGuide(true);
    choose(target.problem);
    showManual(!data.problems.some(item => item.id === target.problem && planFor(item)));
    const frame=requestAnimationFrame(()=>{
      const row=document.getElementById('repair-'+target.problem);
      const panel = document.getElementById('manual-panel') ?? row;
      panel?.focus({preventScroll:true});
      panel?.scrollIntoView?.({block:'start'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[target,id,data.problems]);
  const ready = data.status === 'finished' ? data.problems.filter(planFor) : [];
  const other = data.problems.filter((item) => item.verification?.verdict !== 'false-alarm' && !ready.includes(item));
  const selected = ready.find(item => item.id === attempt);
  const hideManual = ready.length > 0 && !manual;
  const current = other.find(item=>item.id===choice) ?? other[0];
  const destination = intoNewFolder ? data.folder + '-mtool-fixes' : data.folder;
  return (
    <div className="fix-guide" aria-busy={pending}>
      <ReportFlow data={data} count={ready.length} control={<button
        className="primary"
        disabled={pending}
        aria-expanded={guide}
        aria-controls="fix-checklist"
        onClick={() => showGuide(!guide)}
      >
        Review fixes
      </button>}/>
      <section id="fix-checklist" aria-label="Fix checklist" hidden={!guide}>
        <div className="change-meta" role="status">
          <strong>{copy ? 'Applied in a copy' : attempt ? pending ? 'Applying and rechecking…' : 'Check the result below' :
            ready.length ? 'Awaiting approval' : 'Manual review'}</strong>
          <span>{data.project}{ready.length ? ' · '+ready.length+(ready.length===1?' tested change':' tested changes') : ''}</span>
        </div>
        <ol className="repair-list">
          {(selected ? [selected] : ready).map((item) => (
            <li key={id + item.id} tabIndex={-1} id={'repair-'+item.id}>
              <h2>{item.preview?.status === 'ready' ? 'Create '+item.preview.file : item.title}</h2>
                {item.preview?.status === 'ready' && <p>{item.preview.file === 'CHANGELOG.md'
                  ? 'Add a starter file for release notes. This will leave application code and the other findings unchanged.'
                  : item.title}</p>}
              {item.place && (
                <code>
                  {item.place.file}:{item.place.line} · {item.place.certainty}
                </code>
              )}
              {(() => {
                const plan = planFor(item);
                if (!plan || data.status !== 'finished') return null;
                if (item.preview?.status === 'ready') {
                  const {file, content} = item.preview;
                  const header = /^\+ create (.+) \(\d+ lines\)\n\n/.exec(plan.diff);
                  if (!header || header[1] !== file || typeof content !== 'string' || !content.trim() ||
                    plan.diff.slice(header[0].length) !== content)
                    return <p role="alert">The preview differs from the tested change. Recheck this folder before approval.</p>;
                }
                const full=/^\+ create .* \(\d+ lines\)$/.test(plan.diff)
                  ? texts[JSON.stringify([data.folder,plan.plan_id,plan.diff])] : plan.diff;
                if(!full) return <p role="status">{full===null ? 'Full preview unavailable. Approval disabled. Recheck this folder.' : 'Checking the proposed file…'}</p>;
                return (
                  <>
                    <strong className="copy-proof">Tested in a copy</strong>
                    <pre dir="ltr" aria-label="Proposed change">{full}</pre>
                    {!attempt && <>
                      <label className="fix-option">
                        <input type="checkbox" disabled={pending} checked={intoNewFolder} onChange={e => setIntoNewFolder(e.target.checked)} />
                        <span>Apply in a new folder next to this one</span>
                      </label>
                      <div className="change-path">
                        <strong>{intoNewFolder ? 'New copy · Original stays unchanged' : 'Edit the original folder'}</strong>
                        <code>{destination}</code>
                        {intoNewFolder && <small>Mtool adds a number if the folder name is taken.</small>}
                      </div>
                      <p>{plan.retest}</p>
                    </>}
                    {!attempt && (
                      <button
                        className="primary"
                        disabled={pending}
                        onClick={() =>
                          action(async () => {
                            setAttempt(item.id);
                            const result = await request<{
                              examination_id: string;
                              folder?: string;
                              applied?: { folder?:string; status: string; message: string };
                              status?: string;
                              message?: string;
                            }>(
                              '/api/examinations' +
                                '/' +
                                encodeURIComponent(id) +
                                '/problems/' +
                                item.id +
                                '/apply',
                              {
                                method: 'POST',
                                headers: {
                                  'Content-Type': 'application/json',
                                },
                                body: JSON.stringify({
                                  plan_id: plan.plan_id,
                                  into_new_folder: intoNewFolder,
                                }),
                              },
                            );
                            if (
                              result?.status === 'rolled_back' ||
                              result?.status === 'failed'
                            )
                              throw Error(
                                (result.status === 'rolled_back'
                                  ? 'Fix rolled back. '
                                  : 'Fix failed. ') +
                                  (typeof result.message === 'string'
                                    ? result.message
                                    : ''),
                              );
                            if (
                              result.applied?.status==='applied' && intoNewFolder &&
                              typeof result.applied.folder==='string' && result.applied.folder && result.applied.folder!==data.folder
                            ) {
                              if (result.folder === result.applied.folder && typeof result.examination_id === 'string' &&
                                  /^[\w-]+$/.test(result.examination_id) && result.examination_id !== id) {
                                open(result.examination_id, result.applied.message);
                                return;
                              }
                              setCopy(result.applied.folder);
                              return;
                            }
                            if (
                              typeof result?.examination_id !== 'string' ||
                              !/^[\w-]+$/.test(result.examination_id) ||
                              result.examination_id === id
                            )
                              throw Error(
                                'No new test report received. Check the project before retrying.',
                              );
                            if (
                              result.applied?.status === 'applied' &&
                              typeof result.applied.message === 'string'
                            )
                              open(
                                result.examination_id,
                                result.applied.message,
                              );
                            else open(result.examination_id);
                          })
                        }
                      >
                        Approve and fix
                      </button>
                    )}
                    {attempt===item.id && copy && <div>
                      <p role="status">Fix applied in <code>{copy}</code>. Check this copy to see the updated findings.</p>
                      <button disabled={pending} onClick={()=>action(()=>checkCopy(copy))}>Check fixed copy</button>
                    </div>}
                    {attempt === item.id && !copy && (
                      <p role="status">
                        {pending
                          ? 'Mtool is applying the approved change and rerunning the check. Wait for the result.'
                          : 'Recheck the folder for a new plan.'}
                      </p>
                    )}
                  </>
                );
              })()}
            </li>
          ))}
        </ol>
        {!attempt && ready.length > 0 && other.length > 0 && (
          <button type="button" className="manual-toggle" aria-expanded={manual} onClick={()=>showManual(!manual)}>
            <span>{other.length} {other.length === 1 ? 'finding needs' : 'findings need'} manual work</span>
            <span aria-hidden="true">{manual ? ' −' : ' +'}</span>
          </button>
        )}
        {!attempt && !hideManual && other.length > 0 && data.status === 'finished' && (
          <div id="manual-panel" tabIndex={-1}>
            {other.length>1 && <div className="manual-picker">
              <label>Finding {other.indexOf(current!)+1} of {other.length}
                <select aria-label="Choose a manual finding" value={current?.id} onChange={e=>choose(e.target.value)}>
                  {other.map((p,i)=><option key={p.id} value={p.id}>{i+1} · {p.title}</option>)}
                </select>
              </label>
            </div>}
            {other.map(item=><div key={item.id} id={'repair-'+item.id} hidden={current!==item} className="manual-card">
              {themeStorageFailure(item) ? <ThemeGuide item={item} link={<Location folder={data.folder} file={item.place!.file} line={item.place!.line} label={'Open '+item.place!.file+':'+item.place!.line+' in VS Code ↗'}/>}/> :
                failedRequest(item) ? <RequestHelp examination={data.runs?id:undefined} item={item} steps={data.steps}/> : <>
                <h2>{item.title}</h2>
                {item.place && <Location folder={data.folder} file={item.place.file} line={item.place.line}/>}
                <FileHelp project={data.project} item={item} />
                <details><summary>Why a manual fix?</summary><p>{manualReason(item)}</p>{item.why && <p>{item.why}</p>}</details>
              </>}
            </div>)}
            <details className="optional-ai"><summary>Find fixes with AI · Optional</summary>
            {data.hadAi && !ready.length && <p>No change passed verification in this run.</p>}
            <p>
              Run tests in a copy and send relevant code and findings to the
              configured AI provider (Groq by default). This may use paid credits. Only use trusted projects. Review the
              exact change before Mtool edits your folder.
            </p>
            <button
              disabled={pending}
              className="secondary"
              onClick={() => action(prepare)}
            >
              Run tests and find fixes with AI
            </button>
            </details>
          </div>
        )}
        <button disabled={pending} onClick={() => action(recheck)}>
          Recheck folder
        </button>
        <span className="recheck-note"> Reads saved files only. No tests run.</span>
      </section>
    </div>
  );
}
