import { useEffect, useState, type ReactNode } from 'react';
import type { Examination, ExaminationStep } from '../../contracts/examination';
import type { ConnectedFolder, WorkspaceEvent } from '../../contracts/workspace';
import { post, request } from './api';
import { Location } from './ReportDetails';
import { rememberRun, useRunCard } from './RunReturn';
import { Mark, ResultCard, plural, type CardCheck, type LiveStep } from './ResultCard';

const LABEL: Record<ConnectedFolder['status'], string> = {
  queued: 'Waiting for its turn',
  running: 'Checking now',
  watching: 'Watching for changes',
  error: 'Needs attention',
};

function isFolder(x: unknown): x is ConnectedFolder {
  const f = x as ConnectedFolder;
  return !!f && typeof f.folder === 'string' && typeof f.project === 'string' && f.status in LABEL && Array.isArray(f.pending?.files);
}

/** Keeps every connected folder up to date. The server decides when to check. */
export function useWorkspace() {
  const [folders, setFolders] = useState<ConnectedFolder[]>([]);
  const [lost, setLost] = useState(false);
  const [live, setLive] = useState<Record<string, LiveStep[]>>({});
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
        if (next.status === 'queued') setLive((old) => ({ ...old, [next.folder]: [] }));
        setFolders((old) => old.some((f) => f.folder === next.folder) ? old.map((f) => (f.folder === next.folder ? next : f)) : [...old, next]);
      } else if (e.kind === 'notifications') setNotifications(e.on);
      else if (e.kind === 'step') {
        const { folder, step, at, shot } = e;
        setLive((old) => ({ ...old, [folder]: [...(old[folder] ?? []).slice(-199), { at, step, shot }] }));
        setFolders((old) => old.map((f) => (f.folder === folder ? { ...f, step } : f)));
      } else if (e.kind === 'removed') setFolders((old) => old.filter((f) => f.folder !== e.folder));
    };
    return () => source.close();
  }, []);
  return { folders, lost, notifications, live };
}

export const connect = (folder: string, allow_runs = false) => post<ConnectedFolder>('/api/workspace', { folder, allow_runs });

export function ConnectedFolders({ folders, lost, notifications, live, open, children }: { children?: ReactNode; live: Record<string, LiveStep[]>; folders: ConnectedFolder[]; lost: boolean; notifications: boolean; open: (id: string, problem?: string) => void }) {
  const [note, setNote] = useState('');
  const [wanted, want] = useState<boolean>(); // shown at once, while the server still works
  async function notify(on: boolean) {
    want(on); setNote(on ? 'Sending a sample to your desktop…' : '');
    try {
      const r = await post<{ on: boolean; shown: boolean; message: string }>('/api/workspace/notifications', { on });
      setNote(!r.on ? 'Notifications are off.' : r.shown ? 'Notifications are on. A sample was sent to your desktop.' : `Notifications are on, but this computer did not show the sample. ${r.message}.`);
    } catch (e) { setNote((e as Error).message); } finally { want(undefined); }
  }
  if (!folders.length && !lost && !children) return null;
  return (
    <section className="connected" aria-labelledby="connected-title">
      <div className="connected-head">
        <h2 id="connected-title">Your checks</h2>
        {folders.length > 0 && <label><input type="checkbox" checked={wanted ?? notifications} disabled={wanted !== undefined} onChange={(e) => void notify(e.target.checked)} />Desktop notifications</label>}
      </div>
      <p role="status" className="connected-note">{note}</p>
      {lost && <p role="alert">Connection to Mtool lost. Reconnecting…</p>}
      {folders.map((f) => <FolderCard key={f.folder} state={f} live={live[f.folder]} open={open} />)}
      {children}
    </section>
  );
}

const CLEAR: Partial<Record<ExaminationStep['status'], CardCheck['state']>> = { done: 'clear', reused: 'clear' };
function toCheck(s: ExaminationStep, report: Examination): CardCheck {
  const had = s.status === 'done' || s.status === 'reused';
  return {
    id: s.id, name: s.name, state: CLEAR[s.status] ?? (s.status as CardCheck['state']), message: s.message || s.why,
    found: had ? s.found : undefined,
    covered: had && s.checked ? plural(s.checked.files, 'file') : undefined,
    findings: report.problems.filter((p) => p.step === s.id).map((p) => ({ id: p.id, examination:report.runs && report.status==='finished'?report.examination_id:undefined, step:p.step, evidence:p.evidence, severity: p.severity, title: p.title, why: p.why, fix: p.fix, tested: p.repair?.verified, verification: p.verification, place: p.place, more:p.more_places, proof: (p.proof === 'ran' ? 'Observed while running' : 'Found in the source') + (p.more_places.length ? `, and in ${plural(p.more_places.length, 'more place')}` : '') })),
    files: s.checked?.names && { names: s.checked.names, total: s.checked.files },
    footer: [s.tools.join(', '), s.status === 'reused' ? 'its files did not change, so the last result counts' : had ? `${s.duration_ms} ms` : ''].filter(Boolean).join(', '),
  };
}

function FolderCard({ state: f, live, open }: { state: ConnectedFolder; live?: LiveStep[]; open: (id: string, problem?: string) => void }) {
  const [report, setReport] = useState<Examination>();
  const [unavailable, setUnavailable] = useState(false);
  const [revision, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asking, ask] = useState(false);
  const active = f.status === 'running' || f.status === 'queued';
  // While queued the workspace still holds the previous examination's id.
  const reportId = f.status === 'queued' ? null : f.examination_id;
  useRunCard('examination',reportId);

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
  const fixes = complete ? current.problems.filter((p) => p.repair?.verified && p.verification?.verdict !== 'false-alarm').length : 0;
  const small = f.pending.added + f.pending.changed + f.pending.deleted;
  const finished = current?.steps.filter((s) => s.status !== 'waiting' && s.status !== 'running').length ?? 0;

  return (
    <ResultCard kind="folder" title={f.project} address={f.folder} folder={f.folder} status={LABEL[f.status]} watching={f.status === 'watching'} tone={f.status === 'error' ? 'error' : f.status === 'running' ? 'running' : 'idle'}
      reason={f.reason + (f.allow_runs ? ' · Tests and browser checks allowed' : ' · Source only')} message={f.message} live={f.status === 'queued' ? [] : live}
      now={active ? { step: f.step ?? (f.status === 'queued' ? 'Waiting for other work to finish. This one starts next.' : 'Starting'), done: finished, total: current?.steps.length } : undefined}
      receipt={complete ? current.sourceReceipt : undefined}
      verification={complete ? current.verification : undefined}
    numbers={complete ? { problems: count('problem'), warnings: count('warning'), notes: count('note'), covered: current.sourceReceipt?.read.length, label: 'Files read' } : undefined}
      checks={current ? current.steps.map((s) => toCheck(s, current)) : []} open={(problem) => open(f.examination_id!, problem)}
      actions={<>
        {f.examination_id && <button type="button" className="primary" onClick={() => open(f.examination_id!)}>{f.status === 'queued' ? 'Open previous report' : f.status === 'running' ? 'Open live report' : 'Open full report'}</button>}
        <button type="button" disabled={busy || active} onClick={() => void act(() => connect(f.folder, f.allow_runs))}>Check now</button>
        {f.allow_runs
          ? <button type="button" disabled={busy || active} onClick={() => void act(() => connect(f.folder, false))}>Source only</button>
          : !asking && <button type="button" disabled={busy || active} onClick={() => ask(true)}>Run tests too</button>}
        <button type="button" className="connected-quiet" disabled={busy} onClick={() => void act(() => post('/api/workspace/remove', { folder: f.folder }))}>Disconnect</button>
      </>}>
      {unavailable && reportId && <p role="alert">Could not load the latest check details.{' '}
        <button type="button" onClick={() => reload(n => n + 1)}>Reload details</button>
      </p>}
      {current?.status === 'stopped' && <p role="status">Check stopped. Results are incomplete.</p>}

      {complete && !current.sourceReceipt?.partial && !current.sourceReceipt?.limited && current.sourceReceipt?.read.length === 0 && <p>No source files were read. Other checks may still have results.</p>}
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
        <span><strong>{fixes} tested {fixes === 1 ? 'fix' : 'fixes'} ready.</strong> Review each change and choose its destination before approval.</span>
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
    </ResultCard>
  );
}
