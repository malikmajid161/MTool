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
  const [copy,setCopy]=useState('');
  const [attempt, setAttempt] = useState('');
  const [intoNewFolder, setIntoNewFolder] = useState(true);
  const id = data.examination_id;
  useEffect(()=>{
    if(target?.report!==id)return;
    showGuide(true);
    const frame=requestAnimationFrame(()=>{
      const row=document.getElementById('repair-'+target.problem);
      row?.focus();
      row?.scrollIntoView?.({block:'center'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[target,id]);
  const ready = data.status === 'finished' ? data.problems.filter(planFor) : [];
  const other = data.problems.filter((item) => item.verification?.verdict !== 'false-alarm' && !ready.includes(item));
  return (
    <div className="fix-guide" aria-busy={pending}>
      <button
        className="primary"
        disabled={pending}
        aria-expanded={guide}
        aria-controls="fix-checklist"
        onClick={() => showGuide(!guide)}
      >
        Review fixes
      </button>
      {!guide && !ready.length && data.status==='finished' &&
        <span className="fix-hint">View manual steps or request AI fixes for testing in a copy.</span>}
      {!guide && ready.length > 0 && (
        <strong role="status">
          {' '}
          Tested fixes ready for review ({ready.length})
        </strong>
      )}
      <section id="fix-checklist" aria-label="Fix checklist" hidden={!guide}>
        <h2>Review fixes</h2>
        <p className="fix-intro">Review the proposed change before approving it for your project.</p>
        <ol className="fix-steps" aria-label="Fix workflow">
          <li><strong>Review</strong><span>Read the exact change and the check used to test it.</span></li>
          <li><strong>Approve</strong><span>Confirm the destination and approve one change.</span></li>
          <li><strong>Check results</strong><span>Check the folder that received the change.</span></li>
        </ol>
        <p className="fix-target"><span>{intoNewFolder ? 'Original project (kept unchanged)' : 'Project receiving the change'}</span><code>{data.folder}</code></p>
        {ready.length > 0 && (
          <p>
            {intoNewFolder ? 'Mtool will apply the change in a new folder and rerun the listed check. Choose Check fixed copy afterwards for a full source review.' : 'Mtool will change the original project, rerun the listed check and open a fresh report.'}
          </p>
        )}
        {other.length > 0 && data.status === 'finished' && (
          <div>
            {data.hadAi && !ready.length && <p>No change passed verification in this run.</p>}
            <p>
              Run tests in a copy and send relevant code and findings to the
              configured AI provider (Groq by default). This may use paid credits. Only use trusted projects. Review the
              exact change before Mtool edits your folder.
            </p>
            <button
              disabled={pending}
              className="primary"
              onClick={() => action(prepare)}
            >
              Run tests and find fixes with AI
            </button>
          </div>
        )}
        <ol>
          {[...ready, ...other].map((item) => (
            <li key={id + item.id} tabIndex={-1} id={'repair-'+item.id}>
              <strong>{item.title}</strong>
              {item.place && (
                <code>
                  {item.place.file}:{item.place.line} · {item.place.certainty}
                </code>
              )}
              <p>{item.why}</p>
              {(() => {
                const plan = planFor(item);
                if (!plan || data.status !== 'finished')
                  return (
                    <>
                      <b>No tested fix available</b>
                      <FileHelp project={data.project} item={item} />
                    </>
                  );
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
                    <p>
                      After applying this change, Mtool will retest the project.{' '}
                      {plan.retest}
                    </p>
                    {!attempt && (
                      <label className="fix-option">
                        <input type="checkbox" disabled={pending || !!attempt} checked={intoNewFolder} onChange={(e) => setIntoNewFolder(e.target.checked)} />
                        <span>
                          Apply in a new folder next to this one, so the original stays untouched.
                          <br />
                          <small>Mtool will create <code>{(data.folder || '').split(/[\\/]/).pop()}-mtool-fixes</code> as a sibling of this project, apply the change there and re-run the check.</small>
                        </span>
                      </label>
                    )}
                    {!attempt && (
                      <button
                        className="primary"
                        disabled={pending}
                        onClick={() =>
                          action(async () => {
                            setAttempt(item.id);
                            const result = await request<{
                              examination_id: string;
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
                      <p role="status">Fix applied in <code>{copy}</code>. The automatic report checks the original folder.</p>
                      <button disabled={pending} onClick={()=>action(()=>checkCopy(copy))}>Check fixed copy</button>
                    </div>}
                    {attempt === item.id && !copy && (
                      <p role="status">
                        {pending
                          ? 'Applying the approved change and requesting a fresh test report…'
                          : 'Recheck the folder for a new plan.'}
                      </p>
                    )}
                  </>
                );
              })()}
            </li>
          ))}
        </ol>
        <button disabled={pending} onClick={() => action(recheck)}>
          Recheck folder
        </button>
      </section>
    </div>
  );
}
