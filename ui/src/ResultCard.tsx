import { SourceCoverage } from './SourceList';
import { starterTask } from './repairPreview';
import { Diff } from './FixIt';
import { RequestHelp, failedRequest } from './RequestHelp';
import type { HealthProblem, HealthReview } from '../../contracts/health';
import { SourceCheck, VerificationSummary } from './Verification';
import type { ReactNode } from 'react';
import { DisclosureIcon } from './DisclosureIcon';
import { Location } from './ReportDetails';
import './connected-folders.css';

/** One look for the result of a folder, a repository and a website. */
export interface CardFinding { examination?:string; evidence?:string[]; step?:string; verification?: HealthProblem['verification']; preview?: HealthProblem['preview']; id: string; severity: 'problem' | 'warning' | 'note'; title: string; why: string; /** What to change. */ fix?: string; /** Mtool prepared this change and tested it. */ tested?: boolean; proof?: string; place?: HealthProblem['place']; more?: HealthProblem['more_places']; repository?: string; revision?: string; link?: string }
export interface CardCheck {
  id: string;
  name: string;
  /** clear: it ran and found nothing. Findings decide the look of a check that found something. */
  state: 'clear' | 'running' | 'waiting' | 'blocked' | 'skipped';
  /** What it covered, such as "15 files". */
  covered?: string;
  message?: string;
  found?: number;
  findings: CardFinding[];
  files?: { names: string[]; total: number };
  footer?: string;
}
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function ResultCard({ kind, title, address, status, tone, reason, message, now, live = [], numbers, verification, receipt, checks, folder, open, children, actions, unfold = true, watching = false }: {
  /** Connected and waiting for the next change. */ watching?: boolean;
  kind: 'folder' | 'github' | 'website';
  title: string; address: string; status: string; tone: 'idle' | 'running' | 'error';
  reason: string; message?: string | null;
  now?: { step: string; done?: number; total?: number };
  receipt?: HealthReview['sourceReceipt'];
  verification?: HealthReview['verification'];
  numbers?: { problems: number; warnings: number; notes: number; covered?: number; label: string };
  live?: LiveStep[]; checks: CardCheck[]; folder?: string; open: (finding: string) => void;
  children?: ReactNode; actions: ReactNode; unfold?: boolean;
}) {
  const found = checks.filter((c) => c.found || c.findings.length).length;
  return (
    <article className="connected-folder" data-status={tone} data-watching={watching || undefined} aria-label={title}>
      <header>
        <span className="connected-icon"><DisclosureIcon name={kind === 'folder' ? 'folder' : kind === 'github' ? 'branch' : 'globe'} /></span>
        <div><h3>{title}</h3><code>{address}</code></div>
        <b className="connected-status" role="status">{status}</b>
      </header>
      <p className="connected-reason">{reason}</p>
      {message && <p role="alert">{message}</p>}
      {now && (live.length === 0 || !!now.total) && <div className="connected-now">
        {live.length === 0 && <span>{now.step}</span>}
        {!!now.total && <><progress max={now.total} value={now.done} aria-label="Checks finished" /><small>{now.done} of {now.total} checks</small></>}
      </div>}
      {live.length > 0 && <Live steps={live} running={!!now} />}
      {numbers && !now && (
        <div className="report-numbers">
          {([[numbers.problems, 'Problems', 'problem'], [numbers.warnings, 'Warnings', 'warning'], [numbers.notes, 'Notes', 'note'], [numbers.covered, numbers.label, 'files']] as const).map(([value, label, look]) => value !== undefined && (
            <div key={label} data-tone={value ? look : 'none'}><strong>{value}</strong>{label}</div>
          ))}
        </div>
      )}
      {!now && <SourceCoverage receipt={receipt}/>}
      {!now && <VerificationSummary result={verification}/>}
      {checks.length > 0 && (
        <details className="connected-list" open={unfold}>
          <summary>{plural(checks.length, 'check')}{found > 0 && `, ${found} with findings`}</summary>
          <div className="connected-checks">{checks.map((c) => <Check key={c.id} check={c} folder={folder} open={open} />)}</div>
        </details>
      )}
      {children}
      <div className="connected-actions">{actions}</div>
    </article>
  );
}

export interface LiveStep { at: string; step: string; shot?: string }
const SHOT = /^\/api\/site-checks\/[\w-]+\/screenshots\/[\w-]+$/;
/** What Mtool does now, newest first, with pictures of what its browser shows. */
function Live({ steps, running }: { steps: LiveStep[]; running: boolean }) {
  const newest = [...steps].reverse(), shot = newest.find((s) => s.shot && SHOT.test(s.shot));
  const body = <div className="connected-live-body" data-picture={!!shot}>
    <ol aria-label="Steps, newest first" tabIndex={0}>{newest.map((s, i) => <li key={steps.length - i}><time dateTime={s.at}>{new Date(s.at).toLocaleTimeString()}</time><span>{s.step}</span></li>)}</ol>
    {shot && <a href={shot.shot}><img src={shot.shot} alt={'Browser: ' + shot.step} /><small>{shot.step}</small></a>}
  </div>;
  return running
    ? <section className="connected-live" aria-label="Live activity">{body}</section>
    : <details className="connected-list connected-live"><summary>What Mtool did ({plural(steps.length, 'step')})</summary>{body}</details>;
}

const STATE = { waiting: 'Waiting', running: 'Checking', blocked: 'Blocked', skipped: 'Not run' };

function Check({ check: c, folder, open }: { check: CardCheck; folder?: string; open: (finding: string) => void }) {
  const has = (severity: string) => c.findings.some((f) => f.severity === severity);
  const tone = has('problem') ? 'problem' : has('warning') ? 'warning' : c.findings.length ? 'note' : c.found || c.files?.total === 0 ? 'pending' : c.state;
  const result = c.found !== undefined ? plural(c.found, 'finding') : c.findings.length ? plural(c.findings.length, 'finding') : c.state === 'clear' ? 'nothing found' : STATE[c.state];
  return (
    <details className="connected-check" data-tone={tone}>
      <summary><span className="connected-row">
        <Mark tone={tone} />
        <span>{c.name}</span>
        <small>{[c.covered, result].filter(Boolean).join(', ')}</small>
      </span></summary>
      <div className="connected-detail">
        {c.found !== undefined && c.found !== c.findings.length && <p>The check count is recorded before findings are grouped and linked in the report.</p>}
        {!c.findings.length && c.message && <p>{c.message}</p>}
        {c.findings.map((f) => (
          <div key={f.id} className="connected-finding">
            <span className={'severity ' + f.severity}>{f.severity}</span>
            <div>
              <button type="button" onClick={() => open(f.id)}>{f.title}</button>
              {f.place && (folder || f.repository ? <Location folder={folder ?? f.repository} revision={f.revision} file={f.place.file} line={f.place.line} /> : <code>{f.place.file}:{f.place.line}</code>)}
              {f.link && <code>{f.link}</code>}
              <p>{f.why}</p>
              <SourceCheck check={f.verification}/>
              {failedRequest(f) && !f.tested && f.verification?.verdict !== 'false-alarm' ?
                <RequestHelp examination={f.examination} item={f} steps={[{id:c.id,message:c.message??''}]}/> : f.fix && f.verification?.verdict !== 'false-alarm' && <p className="connected-fix"><b>{f.preview?.status === 'ready' ? 'Tested preview ready' : f.tested ? 'Tested fix ready' : 'Suggested change'}</b> {f.fix}</p>}
              {f.verification?.verdict !== 'false-alarm' && (f.preview || f.verification || f.tested) && <>
                {!failedRequest(f) && !f.tested && f.preview?.status !== 'ready' && <strong className="manual-note">Manual change needed</strong>}
                {f.preview?.status === 'ready' && <details className="finding-evidence">
                  <summary>Preview {f.preview.file}</summary>
                  {typeof f.preview.diff === 'string' && f.preview.diff.trim()
                    ? <Diff text={f.preview.diff}/>
                    : <pre>{f.preview.content}</pre>}
                  <p>{f.preview.checked || (!f.preview.diff && starterTask(f.preview.file)) || 'Tested in a temporary copy. Open the finding to check your own folder.'}</p>
                </details>}
                {f.place && !!f.place.lines?.length && <details className="finding-evidence">
                  <summary>View source evidence</summary>
                  <pre>{f.place.lines.map((text,i) => {
                    const n=f.place!.first_line+i;
                    return <span key={n} data-cited={n === f.place!.line}>{n}  {text}</span>;
                  })}</pre>
                  {f.more?.map(({file,line},i)=><div key={i}>Also reported at <Location folder={folder ?? f.repository} revision={f.revision} file={file} line={line}/></div>)}
                </details>}
                <button className="finding-action" onClick={() => open(f.id)}>{f.tested ? 'Review tested fix' : 'Open finding'} →</button>
              </>}
              {f.proof && <small>{f.proof}</small>}
            </div>
          </div>
        ))}
        {c.files && c.files.names.length > 0 && (
          <details className="connected-files">
            <summary>Files in this check ({c.files.total})</summary>
            <ul>{c.files.names.map((n) => <li key={n}><Location folder={folder} file={n} label={n} line={1} /></li>)}</ul>
            {c.files.total > c.files.names.length && <p>The first {c.files.names.length} are shown.</p>}
          </details>
        )}
        {c.footer && <small>{c.footer}</small>}
      </div>
    </details>
  );
}

export function Mark({ tone }: { tone: string }) {
  if (tone === 'running') return <span className="connected-spin" aria-hidden="true" />;
  const path = tone === 'clear' ? 'M5 10l3.5 3.5L15 7' : tone === 'problem' || tone === 'warning' ? 'M10 5v6m0 3.5v.01' : tone === 'note' ? 'M10 9.5V15m0-9.5v.01' : 'M6 10h8';
  return <svg className="connected-mark" viewBox="0 0 20 20" aria-hidden="true"><path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
