import { useEffect, useState } from 'react';
import type { ConnectedFolder, WorkspaceEvent } from '../../contracts/workspace';
import { post } from './api';
import './connected-folders.css';

const LABEL: Record<ConnectedFolder['status'], string> = {
  queued: 'Waiting for its turn',
  running: 'Checking now',
  watching: 'Watching for changes',
  error: 'Needs attention',
};
const KEEP = 200;
type Line = { at: string; step: string };

function isFolder(x: unknown): x is ConnectedFolder {
  const f = x as ConnectedFolder;
  return !!f && typeof f.folder === 'string' && typeof f.project === 'string' && f.status in LABEL && Array.isArray(f.pending?.files);
}

/** Every folder Mtool keeps checking, live. The server decides when to check; this only shows it. */
export function ConnectedFolders({ open }: { open: (id: string) => void }) {
  const [folders, setFolders] = useState<ConnectedFolder[]>([]);
  const [log, setLog] = useState<Record<string, Line[]>>({});
  const [lost, setLost] = useState(false);
  const [path, setPath] = useState('');
  const [runs, setRuns] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/workspace/events');
    source.onopen = () => setLost(false);
    // The browser reconnects by itself, and the server then sends the full state again.
    source.onerror = () => setLost(true);
    source.onmessage = (message) => {
      let e: WorkspaceEvent;
      try { e = JSON.parse(message.data); } catch { return; }
      if (e.kind === 'snapshot' && Array.isArray(e.folders)) setFolders(e.folders.filter(isFolder));
      else if (e.kind === 'folder' && isFolder(e.state)) {
        const next = e.state;
        setFolders((old) => old.some((f) => f.folder === next.folder) ? old.map((f) => (f.folder === next.folder ? next : f)) : [...old, next]);
        if (next.status === 'queued') setLog((old) => ({ ...old, [next.folder]: [] }));
      } else if (e.kind === 'step') {
        const { folder, step, at } = e;
        setFolders((old) => old.map((f) => (f.folder === folder ? { ...f, step } : f)));
        setLog((old) => ({ ...old, [folder]: [...(old[folder] ?? []).slice(1 - KEEP), { at, step }] }));
      } else if (e.kind === 'removed') setFolders((old) => old.filter((f) => f.folder !== e.folder));
    };
    return () => source.close();
  }, []);

  async function act(work: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await work(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }

  return (
    <section className="connected" aria-labelledby="connected-title">
      <h2 id="connected-title">Connected folders</h2>
      <p>Mtool checks a folder as soon as you connect it, and again after a big change: 5 new files, 10 changes in total, or a change to dependencies, configuration or a database schema.</p>
      <form onSubmit={(e) => { e.preventDefault(); void act(() => post('/api/workspace', { folder: path.trim(), allow_runs: runs })).then((ok) => { if (ok) { setPath(''); setRuns(false); } }); }}>
        <label htmlFor="connect-path">Folder path</label>
        <div className="connected-form">
          <input id="connect-path" required value={path} placeholder="C:\Projects\my-app" onChange={(e) => setPath(e.target.value)} />
          <button className="primary" disabled={busy || !path.trim()}>Connect folder</button>
        </div>
        <label className="connected-runs"><input type="checkbox" checked={runs} onChange={(e) => setRuns(e.target.checked)} /> Also run its tests and open its pages, every time. Only for code you trust. It runs in a copy without .env files.</label>
      </form>
      {error && <p role="alert">{error}</p>}
      {lost && <p role="alert">Connection to Mtool lost. Reconnecting…</p>}
      {folders.map((f) => {
        const waiting = f.pending.added + f.pending.changed + f.pending.deleted, lines = log[f.folder] ?? [];
        return (
          <article key={f.folder} className="connected-folder" data-status={f.status}>
            <header>
              <div><h3>{f.project}</h3><code>{f.folder}</code></div>
              <strong className="connected-status" role="status">{LABEL[f.status]}</strong>
            </header>
            {f.status === 'running' && <p className="connected-step">{f.step ?? 'Starting'}</p>}
            {f.message && <p role="alert">{f.message}</p>}
            {f.summary && f.status !== 'running' && <p>{f.summary}</p>}
            <p className="connected-reason">{f.status === 'watching' || f.status === 'error' ? 'Last check started because' : 'Reason'}: {f.reason}</p>
            {waiting > 0 && (
              <details>
                <summary>{waiting} small {waiting === 1 ? 'change' : 'changes'} since the last check</summary>
                <ul>{f.pending.files.map((x) => <li key={x.file}><code>{x.file}</code> {x.change}</li>)}</ul>
                {waiting > f.pending.files.length && <p>First {f.pending.files.length} shown.</p>}
              </details>
            )}
            {lines.length > 0 && (
              <details>
                <summary>What Mtool did ({lines.length} {lines.length === 1 ? 'step' : 'steps'})</summary>
                <ol>{lines.map((l, i) => <li key={i}><time dateTime={l.at}>{new Date(l.at).toLocaleTimeString()}</time> {l.step}</li>)}</ol>
              </details>
            )}
            <div className="connected-actions">
              {f.examination_id && <button type="button" onClick={() => open(f.examination_id!)}>{f.status === 'running' ? 'Open live report' : 'Open report'}</button>}
              <button type="button" disabled={busy || f.status === 'running' || f.status === 'queued'} onClick={() => void act(() => post('/api/workspace', { folder: f.folder, allow_runs: f.allow_runs }))}>Check now</button>
              <button type="button" disabled={busy} onClick={() => void act(() => post('/api/workspace/remove', { folder: f.folder }))}>Disconnect</button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
