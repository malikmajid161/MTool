import './verification.css';
import { useId, useState, type ReactNode } from 'react';
import { exampleFix } from './exampleFix';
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
    <strong>{labels[check.verdict]}</strong> <span>{check.reason}</span>
  </div>;
}

/** The next step for a finding of a read-only copy: the tested file, or how to change the code by hand. */
export function RepositoryPreview({ item, location, checkout }: { item: HealthProblem; location?: ReactNode; checkout: () => void }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState('');
  const panel = useId();
  const preview = item.preview!;
  const ready = preview.status === 'ready' && typeof preview.file === 'string' && preview.file.trim() &&
    typeof preview.content === 'string' && preview.content.trim() ? preview : undefined;
  const reason = preview.status === 'unavailable' && typeof preview.reason === 'string' && preview.reason.trim()
    ? preview.reason : 'This preview is incomplete. Run a fresh check.';
  const example = ready ? undefined : exampleFix(item.place);
  const again = <button type="button" onClick={checkout}>Choose the folder on my computer</button>;
  return <>
    <button type="button" className="primary repair-jump" aria-controls={panel} aria-expanded={open}
      onClick={() => setOpen(!open)}>{open ? 'Hide the fix' : ready ? 'See the tested fix' : 'How to fix it'}</button>
    <div id={panel} className="repository-preview" hidden={!open}>
      {open && (ready ? <>
        <strong>Tested in a copy · Create <code>{ready.file}</code></strong>
        <pre aria-label="Proposed change" dir="ltr">{ready.content}</pre>
        <p>The delivery check no longer reported this finding after adding the file in a temporary copy. To use it, choose the project folder on your computer. Mtool prepares a fresh plan there and asks before it changes anything.</p>
        {again}
      </> : <>
        <strong>Fix this by hand in three steps</strong>
        <p>{reason}</p>
        <ol className="hand-fix">
          <li><b>Open the place.</b> {location ?? 'This finding has no single file. Use the evidence below.'}</li>
          <li><b>Make the change.</b> {item.fix}
            {example && <div className="hand-example">
              <small>Now</small><pre>{example.now}</pre>
              <small>Example · not tested</small><pre data-new>{example.then}</pre>
              <button type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(example.then); setCopied('Copied'); } catch { setCopied('Select the text to copy'); }
              }}>{copied || 'Copy example'}</button>
            </div>}
          </li>
          <li><b>Check again.</b> Choose the changed folder. The finding should be gone.<div>{again}</div></li>
        </ol>
      </>)}
    </div>
  </>;
}
