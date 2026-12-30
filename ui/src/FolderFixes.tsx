import { useEffect, useState } from 'react';
import type { Examination } from '../../contracts/examination';
import { FixIt } from './FixIt';
import { FileHelp, planFor } from './FileHelp';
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
  const [guide, showGuide] = useState(() => location.hash === '#fix-checklist');
  useEffect(() => {
    if (data.status === 'finished' && location.hash === '#fix-checklist')
      document.getElementById('fix-checklist')?.scrollIntoView?.({block:'start'});
  }, [data.status]);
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
      <section id="fix-checklist" aria-label="Fix checklist" hidden={!guide}>{guide && <>
        <h2>Review fixes</h2>
        <p className="fix-intro">Review the proposed change before approving it for your project.</p>
        <ol className="fix-steps" aria-label="Fix workflow">
          <li><strong>Review</strong><span>Read the exact change and the check used to test it.</span></li>
          <li><strong>Approve</strong><span>Confirm the destination and approve one change.</span></li>
          <li><strong>Check results</strong><span>Check the folder that received the change.</span></li>
        </ol>
        <p className="fix-target"><span>Project</span><code>{data.folder}</code></p>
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
                      {item.preview?.status === 'unavailable' && <p>{item.preview.reason}</p>}
                      <FileHelp project={data.project} item={item} />
                    </>
                  );
                return <FixIt id={id} folder={data.folder} item={item} disabled={pending} open={open}
                  checkCopy={folder=>void action(()=>checkCopy(folder))} recheck={()=>void action(recheck)}/>;
              })()}
            </li>
          ))}
        </ol>
        <button disabled={pending} onClick={() => action(recheck)}>
          Recheck folder
        </button>
      </>}</section>
    </div>
  );
}
