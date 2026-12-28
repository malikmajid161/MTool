import { useEffect, useState } from 'react';
import type { Examination, ExaminationStep, ExaminedProblem } from '../../contracts/examination';
import type { ConnectedFolder, WorkspaceEvent } from '../../contracts/workspace';
import { post, request } from './api';
import { DisclosureIcon } from './DisclosureIcon';
import { Location } from './ReportDetails';
import { rememberRun } from './RunReturn';
import './connected-folders.css';

const LABEL: Record<ConnectedFolder['status'], string> = {
  queued: 'Waiting for its turn',
  running: 'Checking now',
  watching: 'Watching for changes',
  error: 'Needs attention',
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function isFolder(x: unknown): x is ConnectedFolder {
  const f = x as ConnectedFolder;
  return !!f && typeof f.folder === 'string' && typeof f.project === 'string' && f.status in LABEL && Array.isArray(f.pending?.files);
}

/** Keeps every connected folder up to date. The server decides when to check. */
export function useWorkspace() {
  const [folders, setFolders] = useState<ConnectedFolder[]>([]);
  const [lost, setLost] = useState(false);
  const [notifications, setNotifications] = useState(true);
  const runningId = folders.find(f => f.status === 'running')?.examination_id;
  useEffect(() => {
    if (runningId) rememberRun('examination', runningId);
  }, [runningId]);
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/workspace/events');
    source.onopen = () => setLost(false);
    // The browser reconnects by itself, and the server then sends the full state again.
    source.onerror = () => setLost(true);
    source.onmessage = (message) => {
      let e: WorkspaceEvent;
      try { e = JSON.parse(message.data); } catch { return; }
      if (e.kind === 'snapshot' && Array.isArray(e.folders)) { setFolders(e.folders.filter(isFolder)); setNotifications(e.notifications !== false); }
      else if (e.kind === 'folder' && isFolder(e.state)) {
        const next = e.state;
        setFolders((old) => old.some((f) => f.folder === next.folder) ? old.map((f) => (f.folder === next.folder ? next : f)) : [...old, next]);
      } else if (e.kind === 'notifications') setNotifications(e.on);
      else if (e.kind === 'step') {
        const { folder, step } = e;
        setFolders((old) => old.map((f) => (f.folder === folder ? { ...f, step } : f)));
      } else if (e.kind === 'removed') setFolders((old) => old.filter((f) => f.folder !== e.folder));
    };
    return () => source.close();
  }, []);
  return { folders, lost, notifications };
}

export const connect = (folder: string, allow_runs = false) => post<ConnectedFolder>('/api/workspace', { folder, allow_runs });

export function ConnectedFolders({ folders, lost, notifications, open }: { folders: ConnectedFolder[]; lost: boolean; notifications: boolean; open: (id: string, problem?: string) => void }) {
  const [note, setNote] = useState('');
  const [wanted, want] = useState<boolean>(); // shown at once, while the server still works
  async function notify(on: boolean) {
    want(on); setNote(on ? 'Sending a sample to your desktop…' : '');
    try {
      const r = await post<{ on: boolean; shown: boolean; message: string }>('/api/workspace/notifications', { on });
      setNote(!r.on ? 'Notifications are off.' : r.shown ? 'Notifications are on. A sample was sent to your desktop.' : `Notifications are on, but this computer did not show the sample. ${r.message}.`);
    } catch (e) { setNote((e as Error).message); } finally { want(undefined); }
  }
  if (!folders.length && !lost) return null;
  return (
    <section className="connected" aria-labelledby="connected-title">
      <div className="connected-head">
        <h2 id="connected-title">Connected folders</h2>
        <label><input type="checkbox" checked={wanted ?? notifications} disabled={wanted !== undefined} onChange={(e) => void notify(e.target.checked)} />Desktop notifications</label>
      </div>
      <p role="status" className="connected-note">{note}</p>
      {lost && <p role="alert">Connection to Mtool lost. Reconnecting…</p>}
      {folders.map((f) => <FolderCard key={f.folder} state={f} open={open} />)}
    </section>
  );
}

function FolderCard({ state: f, open }: { state: ConnectedFolder; open: (id: string, problem?: string) => void }) {
  const [report, setReport] = useState<Examination>();
  const [unavailable, setUnavailable] = useState(false);
  const [revision, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asking, ask] = useState(false);
  const active = f.status === 'running' || f.status === 'queued';
  // While queued the workspace still holds the previous examination's id.
  const reportId = f.status === 'queued' ? null : f.examination_id;

  // The steps and findings come from the examination itself, also while it runs.
  useEffect(() => {
    setUnavailable(false);
    if (!reportId) return;
    const stop = new AbortController();
    request<Examination>('/api/examinations/' + encodeURIComponent(reportId), {
      cache: 'no-store', signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15000)])
    }).then((next) => {
      if (stop.signal.aborted) return;
      if (next.examination_id !== reportId || next.folder !== f.folder ||
          !Array.isArray(next.steps) || !Array.isArray(next.problems) ||
          !['running','finished','stopped','error'].includes(next.status) ||
          (!active && next.status === 'running')) {
        setUnavailable(true);
        return;
      }
      setReport(next);
    }).catch(() => { if (!stop.signal.aborted) setUnavailable(true); });
    return () => stop.abort();
  }, [reportId, f.folder, f.status, f.step, active, revision]);

  async function act(work: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const current = !unavailable && report?.examination_id === reportId && (active || report.status !== 'running') ? report : undefined;
  const complete = !active && current?.status === 'finished';
  const count = (severity: string) => current!.problems.filter((p) => p.severity === severity).length;
  const fixes = complete ? current.problems.filter((p) => p.repair?.verified).length : 0;
  const small = f.pending.added + f.pending.changed + f.pending.deleted;
  const finished = current?.steps.filter((s) => s.status !== 'waiting' && s.status !== 'running').length ?? 0;

  return (
    <article className="connected-folder" data-status={f.status} aria-label={f.project}>
      <header>
        <span className="connected-icon"><DisclosureIcon name="folder" /></span>
        <div><h3>{f.project}</h3><code>{f.folder}</code></div>
        <b className="connected-status" role="status">{LABEL[f.status]}</b>
      </header>

      <p className="connected-reason">{f.reason} · {f.allow_runs ? 'Tests and browser checks allowed' : 'Source only'}</p>
      {f.message && <p role="alert">{f.message}</p>}
      {unavailable && reportId && <p role="alert">Could not load the latest check details.{' '}
        <button type="button" onClick={() => reload(n => n + 1)}>Reload details</button>
      </p>}
      {current?.status === 'stopped' && <p role="status">Check stopped. Results are incomplete.</p>}

      {active && <div className="connected-now">
        <span>{f.step ?? (f.status === 'queued' ? 'Waiting for other work to finish. This one starts next.' : 'Starting')}</span>
        {current && current.steps.length > 0 && <>
          <progress max={current.steps.length} value={finished} aria-label="Checks finished" />
          <small>{finished} of {current.steps.length} checks</small>
        </>}
      </div>}

      {complete && (
        <div className="report-numbers">
          {([[count('problem'), 'Problems', 'problem'], [count('warning'), 'Warnings', 'warning'], [count('note'), 'Notes', 'note']] as const).map(([value, label, tone]) => (
            <div key={label} data-tone={value ? tone : 'none'}><strong>{value}</strong>{label}</div>
          ))}
          {current.sourceReceipt && <div><strong>{current.sourceReceipt.read.length}</strong>Files read</div>}
        </div>
      )}
      {complete && current.sourceReceipt?.read.length === 0 && <p>No source files were read. Other checks may still have results.</p>}
      {complete && current.sourceReceipt?.limited && <p>Source file limit reached. Coverage is partial.</p>}

      {current && current.steps.length > 0 && (
        <div className="connected-checks">
          {current.steps.map((s) => <Check key={s.id} step={s} folder={f.folder} problems={current.problems.filter((p) => p.step === s.id)} open={(problem) => open(current.examination_id, problem)} />)}
        </div>
      )}

      {small > 0 && (
        <details className="connected-check">
          <summary><span className="connected-row"><Mark tone="pending" /><span>{plural(small, 'small change')} since this check</span><small>Not checked yet</small></span></summary>
          <div className="connected-detail">
            <ul>{f.pending.files.map((x) => <li key={x.file}>{x.change === 'deleted' ? <code>{x.file}</code> : <Location folder={f.folder} file={x.file} label={x.file} line={1} />} {x.change}</li>)}</ul>
            {small > f.pending.files.length && <p>The first {f.pending.files.length} are shown.</p>}
          </div>
        </details>
      )}

      {fixes > 0 && <div className="connected-fixes">
        <span><strong>{fixes} tested {fixes === 1 ? 'fix' : 'fixes'} ready.</strong> You see each change before you approve it, and you can undo it.</span>
        <button type="button" onClick={() => open(current!.examination_id)}>Review fixes</button>
      </div>}

      {error && <p role="alert">{error}</p>}
      {asking && (
        <div className="connected-ask">
          <strong>Run the code of {f.project}?</strong>
          <p>Mtool will run its tests and open its pages now and after every big change. It uses a copy without .env files, and remembers your choice until you select Source only. Only allow this for code you trust.</p>
          <div className="connected-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => { ask(false); void act(() => connect(f.folder, true)); }}>Allow and check now</button>
            <button type="button" onClick={() => ask(false)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="connected-actions">
        {f.examination_id && <button type="button" className="primary" onClick={() => open(f.examination_id!)}>{f.status === 'queued' ? 'Open previous report' : f.status === 'running' ? 'Open live report' : 'Open full report'}</button>}
        <button type="button" disabled={busy || active} onClick={() => void act(() => connect(f.folder, f.allow_runs))}>Check now</button>
        {f.allow_runs
          ? <button type="button" disabled={busy || active} onClick={() => void act(() => connect(f.folder, false))}>Source only</button>
          : !asking && <button type="button" disabled={busy || active} onClick={() => ask(true)}>Run tests too</button>}
        <button type="button" className="connected-quiet" disabled={busy} onClick={() => void act(() => post('/api/workspace/remove', { folder: f.folder }))}>Disconnect</button>
      </div>
    </article>
  );
}

const STATE: Record<ExaminationStep['status'], string> = { waiting: 'Waiting', running: 'Checking', done: 'Done', reused: 'Unchanged', blocked: 'Blocked', skipped: 'Not run' };

/** One check: what it looked at and what it found. Everything here was recorded by the engine. */
function Check({ step: s, problems, folder, open }: { step: ExaminationStep; problems: ExaminedProblem[]; folder: string; open: (problem: string) => void }) {
  const names = s.checked?.names ?? [], had = s.status === 'done' || s.status === 'reused';
  const worst = problems.some((p) => p.severity === 'problem') ? 'problem' : problems.some((p) => p.severity === 'warning') ? 'warning' : problems.length ? 'note' : had && s.found === 0 && s.checked?.files !== 0 ? 'clear' : s.status;
  return (
    <details className="connected-check" data-tone={worst}>
      <summary><span className="connected-row">
        <Mark tone={worst} />
        <span>{s.name}</span>
        <small>{had ? [s.checked && plural(s.checked.files, 'file'), plural(s.found, 'finding')].filter(Boolean).join(', ') : STATE[s.status]}</small>
      </span></summary>
      <div className="connected-detail">
        {(!had || !problems.length) && <p>{s.message || s.why}</p>}
        {had && s.found !== problems.length && <p>The check count is recorded before findings are grouped and linked in the report.</p>}
        {problems.map((p) => (
          <div key={p.id} className="connected-finding">
            <span className={'severity ' + p.severity}>{p.severity}</span>
            <div>
              <button type="button" onClick={() => open(p.id)}>{p.title}</button>
              {p.place && <Location folder={folder} file={p.place.file} line={p.place.line} />}
              <p>{p.why}</p>
              <small>{p.proof === 'ran' ? 'Observed while running' : 'Found in the source'}{p.more_places.length > 0 && `, and in ${plural(p.more_places.length, 'more place')}`}</small>
            </div>
          </div>
        ))}
        {names.length > 0 && (
          <details className="connected-files">
            <summary>Files in this check ({s.checked!.files})</summary>
            <ul>{names.map((n) => <li key={n}><Location folder={folder} file={n} label={n} line={1} /></li>)}</ul>
            {s.checked!.files > names.length && <p>The first {names.length} are shown.</p>}
          </details>
        )}
        <small>{[s.tools.join(', '), s.status === 'reused' ? 'its files did not change, so the last result counts' : had ? `${s.duration_ms} ms` : ''].filter(Boolean).join(', ')}</small>
      </div>
    </details>
  );
}

function Mark({ tone }: { tone: string }) {
  if (tone === 'running') return <span className="connected-spin" aria-hidden="true" />;
  const path = tone === 'clear' ? 'M5 10l3.5 3.5L15 7' : tone === 'problem' || tone === 'warning' ? 'M10 5v6m0 3.5v.01' : tone === 'note' ? 'M10 9.5V15m0-9.5v.01' : 'M6 10h8';
  return <svg className="connected-mark" viewBox="0 0 20 20" aria-hidden="true"><path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
