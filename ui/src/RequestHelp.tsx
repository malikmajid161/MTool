import {useState} from 'react';
import {post} from './api';
import {rememberRun} from './RunReturn';
import type { HealthProblem } from '../../contracts/health';
import type { ExaminationStep } from '../../contracts/examination';

export type StepInfo = Pick<ExaminationStep, 'id'|'message'>;
type RequestItem = {id:string;title:string; area?:string; evidence?:string[]; step?:string};
export function failedRequest(item: RequestItem) {
  return (!item.area || item.area === 'interface') && item.title === 'A file or request on the page fails';
}

export function RecheckButton({exam, problem}: {exam:string; problem:string}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await post<{site_check_id:string}>('/api/examinations/'+encodeURIComponent(exam)+'/problems/'+encodeURIComponent(problem)+'/website',{allow_runs:true});
      const id = result.site_check_id;
      if(typeof id!=='string' || !/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('The server did not return a website report.');
      rememberRun('site',id);
      location.assign('?site='+id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the website check.');
      setBusy(false);
    }
  }
  return <>
    <button className="primary" type="button" disabled={busy} onClick={start}>{busy?'Starting website…':'Check running website'}</button>
    {busy && <p role="status">Starting the project in a temporary copy. The browser report will open automatically.</p>}
    {error && <><p role="alert">{error}</p><a href="?site">Use a different address</a></>}
  </>;
}

export function RequestHelp({item, steps, examination}: {item: RequestItem; steps?: StepInfo[]; examination?:string}) {
  const step = steps?.find(s => s.id === item.step);
  const preview = step?.message?.startsWith('Static files');
  const match = item.evidence?.[0]?.match(/^https?:\/\/[^/]+(\/[^?#\s]*)(?:[?#].*)?: status (\d{3})$/);
  return <section className="request-help" aria-label="How to check this request">
    <strong>{match ? <>HTTP {match[2]} · <code>{match[1]}</code></> : 'The browser could not load this request'}</strong>
    {!match && item.evidence?.[0] && <pre>{item.evidence[0]}</pre>}
    {preview && <p>Mtool opened a static preview. Your app server may serve this address differently.</p>}
    {examination && item.step?.startsWith('site:') ? <>
      <p>Run this trusted project in a temporary copy to check the page and its requests. No files will be edited.</p>
      <RecheckButton exam={examination} problem={item.id}/>
    </> : <>
      <p>This report has no local website to restart. Check the running page before editing any links.</p>
      <a className="source-action" href="?site">Enter website address</a>
    </>}
    <details><summary>Why no automatic fix?</summary><p>A failed request alone cannot tell us whether to restore a file, change a link or adjust a server route.</p></details>
  </section>;
}

export function manualReason(item: HealthProblem) {
  if (item.title === 'No tests run when code is pushed')
    return 'Choose the test command that works locally and the build environment it needs. Check that the same tests run on a test branch.';
  if (item.area === 'structure' && /more than .*lines/i.test(item.title))
    return 'A line count cannot identify which functions belong together. Extract one section and rerun its tests before moving more.';
  if (item.title === 'An error is caught and thrown away')
    return 'An empty catch can be intentional. Decide whether this action should show a warning, retry or continue silently. Test that choice with the action blocked.';
  if (!item.place) return 'This check did not identify a specific line to edit. Review the evidence before changing a file.';
  return 'This report has no tested edit for this finding. Review the source and test the suggested change before keeping it.';
}
