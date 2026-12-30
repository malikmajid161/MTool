import type { HealthProblem } from '../../contracts/health';
import type { ExaminationStep } from '../../contracts/examination';

export type StepInfo = Pick<ExaminationStep, 'id'|'message'>;
type RequestItem = {title:string; area?:string; evidence?:string[]; step?:string};
export function failedRequest(item: RequestItem) {
  return (!item.area || item.area === 'interface') && item.title === 'A file or request on the page fails';
}

export function RequestHelp({item, steps}: {item: RequestItem; steps?: StepInfo[]}) {
  const step = steps?.find(s => s.id === item.step);
  const preview = step?.message?.startsWith('Static files');
  const match = item.evidence?.[0]?.match(/^https?:\/\/[^/]+(\/[^?#\s]*)(?:[?#].*)?: status (\d{3})$/);
  return <section className="request-help" aria-label="How to check this request">
    <strong>{match ? <>HTTP {match[2]} · <code>{match[1]}</code></> : 'The browser could not load this request'}</strong>
    {!match && item.evidence?.[0] && <pre>{item.evidence[0]}</pre>}
    {preview && <p>Mtool opened a static preview. Your app server may serve this address differently.</p>}
    <p><b>Why there’s no automatic fix</b> · The request alone cannot tell us whether to change a link, restore a file or adjust a server route. No tested edit is ready.</p>
    <ol>
      <li>Start your app as usual. Open the page and check this request in the browser’s Network tab.</li>
      <li>If it loads, keep the current path. If it fails there too, compare the page link with the server route and file name.</li>
      <li>Enter the running page’s URL in the website check to test it again.</li>
    </ol>
    <a className="source-action" href="?site">Check running website</a>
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
