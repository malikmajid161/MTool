import {ThemeGuide, themeStorageFailure} from './ThemeGuide';
import { manualReason } from './RequestHelp';
import './verification.css';
import { useId, useState } from 'react';
import type { FixPreview, HealthProblem, HealthReview } from '../../contracts/health';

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

export function RepositoryPreview({ item, preview, checkout }: { item:HealthProblem; preview: FixPreview; checkout: () => void }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const ready = preview.status === 'ready' && typeof preview.file === 'string' && preview.file.trim() &&
    typeof preview.content === 'string' && preview.content.trim() ? preview : undefined;
  return <>
    <button type="button" className="primary repair-jump" aria-controls={panel} aria-expanded={open}
      onClick={() => setOpen(!open)}>{open ? 'Hide fix details' : ready ? 'Prepare fix' : 'Manual fix guide'}</button>
    <div id={panel} className="repository-preview" hidden={!open}>
      {open && <>
        {ready ? <>
          <strong>Tested in a copy · Create <code>{ready.file}</code></strong>
          <pre aria-label="Proposed change" dir="ltr">{ready.content}</pre>
          <p>The delivery check no longer reported this finding after adding the file in a temporary copy. Check your local files for a fresh plan before approval.</p>
        </> : themeStorageFailure(item) ? <ThemeGuide item={item}/> : <>
          <strong>Why there’s no automatic fix</strong>
          <div>{manualReason(item)}</div>
          <p>{preview.status === 'unavailable' && typeof preview.reason === 'string' && preview.reason.trim()
            ? preview.reason : 'This preview is incomplete. Run a fresh check.'}</p>
        </>}
        <button type="button" onClick={checkout}>Check local checkout</button>
      </>}
    </div>
  </>;
}
