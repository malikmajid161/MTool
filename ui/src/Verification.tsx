import {ThemeGuide, ThemeOutcome, themeStorageFailure} from './ThemeGuide';
import './verification.css';
import { useId, useState, type ReactNode } from 'react';
import {starterTask} from './repairPreview';
import { ByHand, Diff } from './FixIt';
import type { HealthProblem, HealthReview } from '../../contracts/health';

export function VerificationSummary({ result }: { result: HealthReview['verification'] }) {
  if (!result || ![result.total, result.confirmed, result.needs_human, result.suspect]
    .every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  return <div className="verification-summary" aria-label="Source verification" role="group">
    <strong>Source verification</strong>
    <span>{result.confirmed} confirmed</span>
    <span>{result.needs_human} {result.needs_human === 1 ? 'needs' : 'need'} review</span>
    <span>{result.suspect} false {result.suspect === 1 ? 'alarm' : 'alarms'}</span>
  </div>;
}

const labels = { confirmed: 'Confirmed in source', 'false-alarm': 'False alarm', 'needs-human': 'Needs review' };
export function SourceCheck({ check }: { check: HealthProblem['verification'] }) {
  if (!check || !Object.hasOwn(labels, check.verdict) || typeof check.reason !== 'string') return null;
  return <div className="source-check" data-verdict={check.verdict}>
    <strong>{labels[check.verdict]}</strong> <span>{check.reason === 'No verifier rule for this title.' ? 'Mtool cannot confirm this from source alone. Check the evidence below.' : check.reason}</span>
  </div>;
}

/** The next step for a finding of a read-only copy: the change that passed in a copy, or why a person has to make it. */
export function RepositoryPreview({ item, location, checkout }: { item: HealthProblem; location?: ReactNode; checkout: () => void }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const preview = item.preview!;
  const ready = preview.status === 'ready' && typeof preview.file === 'string' && preview.file.trim() &&
    typeof preview.content === 'string' && preview.content.trim() ? preview : undefined;
  const change = ready && typeof ready.diff === 'string' && ready.diff.trim() ? ready.diff : undefined;
  const task = ready && !change && starterTask(ready.file);
  const reason = preview.status === 'unavailable' && typeof preview.reason === 'string' && preview.reason.trim()
    ? preview.reason : 'This preview is incomplete. Run a fresh check.';
  return <div className="fix-panel">
    <button type="button" className="primary repair-jump" aria-controls={panel} aria-expanded={open}
      onClick={() => setOpen(!open)}>{open ? 'Hide the fix' : ready ? 'See the tested fix' : 'How to fix it'}</button>
    <div id={panel} hidden={!open}>
      {open && (ready ? <>
        <strong>{change ? <>Tested in a copy · Change <code>{ready.file}</code></> : <>Create <code>{ready.file}</code> · {task ? 'Starter file' : 'Tested in a copy'}</>}</strong>
        {change ? <Diff text={change}/> : <pre aria-label="Proposed change" dir="ltr">{ready.content}</pre>}
        <p>{task ? 'Only the delivery check was tested in a copy. '+task : ready.checked || 'The delivery check no longer reported this finding after adding the file in a temporary copy.'}</p>
        {change && <ThemeOutcome item={item}/>}
        <p>This report read a download of the repository, so nothing can change here. Choose the project folder on your computer. Mtool tests the change there and asks before it writes anything.</p>
        <button type="button" onClick={checkout}>Choose the folder on my computer</button>
      </> : <ByHand item={item} location={location} reason={reason} more={themeStorageFailure(item) ? <ThemeGuide item={item}/> : undefined}
        again={<button type="button" onClick={checkout}>Choose the folder on my computer</button>}/>)}
    </div>
  </div>;
}
