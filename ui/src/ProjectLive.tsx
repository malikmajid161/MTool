import { DisclosureIcon } from './DisclosureIcon';
import { useEffect, useRef, useState } from 'react';
type Finding = { file: string; line: number | null; title: string; why: string; fix: string; severity: string; impact?: { importers: number } };
function valid(f: Finding) {
  return f && ['file', 'title', 'why', 'fix', 'severity'].every(k => typeof f[k as keyof Finding] === 'string') &&
    (f.line === null || Number.isSafeInteger(f.line)) &&
    (f.impact === undefined || (f.impact && Number.isSafeInteger(f.impact.importers) && f.impact.importers >= 0));
}
export function ProjectLive({ folder }: { folder: string }) {
  const stream = useRef<EventSource | null>(null);
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [findings, setFindings] = useState<Finding[]>([]);
  function stop() { stream.current?.close(); stream.current = null; setActive(false); }
  useEffect(() => () => { stream.current?.close(); stream.current = null; }, [folder]);
  function start() {
    stop(); setFindings([]); setError(''); setMessage('Connecting to project files…');
    try {
      const source = new EventSource('/api/live?folder=' + encodeURIComponent(folder));
      stream.current = source; setActive(true);
      source.onerror = () => { if (stream.current !== source) return; stop(); setError('Connection lost. Start watching again to reconnect.'); };
      source.onmessage = event => {
        if (stream.current !== source) return;
        try {
          const e = JSON.parse(event.data);
          if (e.kind === 'finding' && valid(e.finding)) setFindings(old => [...old.slice(-99), e.finding]);
          else if (e.kind === 'clear' && typeof e.file === 'string') setFindings(old => old.filter(f => f.file !== e.file));
          else if (e.kind === 'watching' && typeof e.message === 'string') setMessage(e.message);
          else if (e.kind === 'count' && typeof e.file === 'string' && Number.isSafeInteger(e.count) && e.count >= 0) setMessage(`${e.file}: ${e.count} static findings on the latest change`);
          else if (e.kind === 'error' && typeof e.message === 'string') { stop(); setError(e.message); }
          else throw Error();
        } catch { stop(); setError('Invalid project event. Watching stopped.'); }
      };
    } catch { stop(); setError('Could not start watching project files.'); }
  }
  return <details className="local-tool" onToggle={e => { if (!e.currentTarget.open) stop(); }}>
    <summary><DisclosureIcon name="watch"/>Watch project changes{active ? ' · active' : ''}</summary>
    <p>Static checks on saved files. Tests and runtime checks stay on demand. Up to 100 latest findings are shown.</p>
    <button type="button" onClick={active ? stop : start}>{active ? 'Stop file watch' : 'Watch project files'}</button>
    <p role="status">{active ? message : 'File watch stopped'}</p>
    {error && <p role="alert">{error}</p>}
    <div style={{maxHeight: '24rem', overflow: 'auto'}} aria-label="Project file findings" tabIndex={0}>
      {findings.map((f, i) => <article className="tool-row" key={f.file + ':' + i}>
        <strong>{f.title}</strong> <code>{f.file}{f.line !== null ? ':' + f.line : ''}</code>
        <p>{f.why}</p><p>{f.fix}</p>
        {f.impact && <p>{f.impact.importers} files depend on this file, directly or indirectly. Estimate from watch start.</p>}
      </article>)}
    </div>
  </details>;
}
