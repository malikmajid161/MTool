import {ReportFlow} from './ReportStatus';
import { ThemeGuide, themeStorageFailure } from './ThemeGuide';
import { Location } from './ReportDetails';
import { RequestHelp, failedRequest, manualReason } from './RequestHelp';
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
  const [choice, choose] = useState('');
  const [manual, showManual] = useState(false);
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
  const hideManual = ready.length > 0 && !manual;
  const current = other.find(item=>item.id===choice) ?? other[0];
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
      <section id="fix-checklist" aria-label="Fix checklist" hidden={!guide}>{guide && <>
        <div className="change-meta" role="status">
          <strong>{ready.length ? 'Awaiting approval' : 'Manual review'}</strong>
          <span>{data.project}{ready.length ? ' · '+ready.length+(ready.length===1?' tested change':' tested changes') : ''}</span>
        </div>
        <ol className="repair-list">
          {ready.map((item) => (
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
              <FixIt id={id} folder={data.folder} item={item} disabled={pending} open={open}
                checkCopy={folder=>void action(()=>checkCopy(folder))} recheck={()=>void action(recheck)}/>
            </li>
          ))}
        </ol>
        {ready.length > 0 && other.length > 0 && (
          <button type="button" className="manual-toggle" aria-expanded={manual} onClick={()=>showManual(!manual)}>
            <span>{other.length} {other.length === 1 ? 'finding needs' : 'findings need'} manual work</span>
            <span aria-hidden="true">{manual ? ' −' : ' +'}</span>
          </button>
        )}
        {!hideManual && other.length > 0 && data.status === 'finished' && (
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
      </>}</section>
    </div>
  );
}
