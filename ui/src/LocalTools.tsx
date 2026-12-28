import { DisclosureIcon } from './DisclosureIcon';
import { useState, useEffect, useRef } from 'react';
import { post } from './api';
import './local-tools.css';

const secret =
  /(?:bearer\s+|(?:password|token|secret|api[_-]?key)\s*["']?\s*[:=]|(?:sk-|gsk_|ghp_|AKIA)[\w-]{12,})/i;
function display(text: string) {
  return text
    .split('\n')
    .map((line) => (secret.test(line) ? '[Sensitive line hidden]' : line))
    .join('\n');
}
type Plan = {
  text: string;
  shell: string;
  risk: 'read' | 'write' | 'dangerous';
  reason: string;
  allowed: boolean;
};
type Result = { output: string; code: number | null; blocked: string | null };
export function Command({ folder }: { folder: string }) {
  const [shell, setShell] = useState('powershell'),
    [command, setCommand] = useState('');
  const [plan, setPlan] = useState<Plan>(),
    [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  function reset() {
    setPlan(undefined);
    setResult(undefined);
    setError('');
  }
  async function submit(approved: boolean) {
    if (busy) return;
    const text = command.trim();
    if (secret.test(text)) {
      setError('Remove sensitive values before checking.');
      return;
    }
    setBusy(true);
    reset();
    try {
      const body = { command: text, shell };
      const p = approved
        ? plan
        : await post<Plan>('/api/command/classify', body);
      if (
        !p ||
        p.text !== text ||
        p.shell !== shell ||
        typeof p.reason !== 'string' ||
        !['write', 'read', 'dangerous'].includes(p.risk)
      )
        throw Error();
      setPlan(p);
      if (p.allowed !== true || p.risk !== (approved ? 'write' : 'read'))
        return;
      const { result: r } = await post<{ result: Result }>('/api/command/run', {
        ...body,
        folder,
        approved,
      });
      if (
        !r ||
        typeof r.output !== 'string' ||
        (r.code !== null && !Number.isInteger(r.code)) ||
        (r.blocked != null && typeof r.blocked !== 'string')
      )
        throw Error();
      setResult(r);
    } catch (e) {
      setPlan(undefined);
      setError(
        display(
          e instanceof Error && e.message
            ? e.message
            : 'No result received. Check the folder before retrying.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="local-tool">
      <summary><DisclosureIcon name="terminal"/>Run a command</summary>
      <p>
        Read commands run immediately in a copy. Writes require approval and are
        logged. Keep credentials out of commands.
      </p>
      <p>
        <code>{folder}</code>
      </p>
      <label>
        Shell
        <select
          disabled={busy}
          value={shell}
          onChange={(e) => {
            reset();
            setShell(e.target.value);
          }}
        >
          <option value="powershell">PowerShell</option>
          <option value="bash">Bash</option>
        </select>
      </label>
      <label>
        Command
        <textarea
          disabled={busy}
          value={command}
          spellCheck={false}
          onChange={(e) => {
            reset();
            setCommand(e.target.value);
          }}
        />
      </label>
      <button
        type="button"
        disabled={busy || !command.trim()}
        onClick={() => submit(false)}
      >
        {busy ? 'Working…' : 'Check command'}
      </button>
      {plan && (
        <div className="tool-row" data-kind={plan.risk}>
          <strong>{plan.risk}</strong> · {plan.shell}
          <pre>{plan.text}</pre>
          {display(plan.reason)}
          {plan.allowed === true &&
            plan.risk === 'write' &&
            !busy &&
            !result && (
              <>
                <p>This changes the original folder at {folder}.</p>
                <button type="button" onClick={() => submit(true)}>
                  Approve and run
                </button>
              </>
            )}
        </div>
      )}
      {result && (
        <div role="status">
          {result.blocked
            ? display(result.blocked)
            : 'Exit code ' + (result.code ?? 'unavailable')}
          <pre>{display(result.output) || 'No output'}</pre>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

type Row = { kind: string; message: string; where?: string; at: string };
const watchLabels = new Map([
  ['document','Page response'], ['dom-ready','Document ready'], ['loaded','Page loaded'],
  ['started','Browser started'], ['navigated','Page navigation'],
  ['console','Console error'], ['script-error','Script error'],
  ['failed-request','Request failed'], ['bad-response','HTTP error'],
  ['stopped','Watcher stopped'], ['error','Could not watch page']
]);
function WatchTime({start,last,pulse}:{start:number;last:number;pulse:number}) {
  const [now,tick] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()),1000);
    return () => window.clearInterval(timer);
  },[]);
  const seconds = (t:number) => Math.max(0,Math.floor((now-t)/1000));
  return <small role="timer">Elapsed {seconds(start)}s {last > 0 && ' · Last event '+seconds(last)+'s ago'}{pulse > 0 && (seconds(pulse)>12 ? ' · Waiting for connection update' : ' · Signal received '+seconds(pulse)+'s ago')}</small>;
}
export function LiveWatch({onScan}:{onScan?:(url:string)=>void}={}) {
  const [pulse,setPulse] = useState(0);
  const [stats,update] = useState({start:0,last:0,pages:0,errors:0,requests:0});
  const [url, setUrl] = useState(''),
    [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState(''),
    [active, setActive] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    if (log.current && follow.current) log.current.scrollTop = log.current.scrollHeight;
  }, [rows]);
  const stream = useRef<EventSource | null>(null);
  useEffect(
    () => () => {
      stream.current?.close();
      stream.current = null;
    },
    [],
  );
  function stop() {
    stream.current?.close();
    stream.current = null;
    setActive(false);
  }
  function start() {
    setPulse(0);
    follow.current = true;
    setError('');
    setRows([]);
    try {
      const u = new URL(url);
      if (
        !/^https?:$/.test(u.protocol) ||
        u.username ||
        u.password ||
        secret.test(url) ||
        !/^(?:localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\]|.+\.(?:localhost|test|local))$/.test(
          u.hostname,
        )
      )
        throw Error();
      const s = new EventSource(
        '/api/observe?url=' + encodeURIComponent(u.href),
      );
      stream.current = s;
      update({start:Date.now(),last:0,pages:0,errors:0,requests:0});
      setActive(true);
      s.onerror = () => {
        if (stream.current === s) {
          stop();
          setError('Connection lost. Start watching again to reconnect.');
        }
      };
      s.onmessage = (e) => {
        if (stream.current !== s) return;
        try {
          const row: Row = JSON.parse(e.data);
          if (
            typeof row.message !== 'string' ||
            typeof row.kind !== 'string' ||
            typeof row.at !== 'string' ||
            (row.where != null && typeof row.where !== 'string')
          )
            throw Error();
          const last = Date.now();
          if (row.kind === 'heartbeat') { setPulse(last); return; }
          update(old=>({...old,last,pages:old.pages+Number(row.kind==='navigated'),
            errors:old.errors+Number(['console','script-error'].includes(row.kind)),
            requests:old.requests+Number(['failed-request','bad-response'].includes(row.kind))}));
          setRows((old) => [...old.slice(-199), row]);
          if (['error', 'stopped'].includes(row.kind)) stop();
        } catch {
          stop();
          setError('Invalid watch event. Watching stopped.');
        }
      };
    } catch {
      setError('Enter a local HTTP or HTTPS address without credentials.');
    }
  }
  return (
    <details
      id="live-watch"
      open={location.hash === '#live-watch'}
      className="local-tool"
      onToggle={(e) => {
        if (!e.currentTarget.open) stop();
      }}
    >
      <summary><DisclosureIcon name="watch"/>Live watch{active ? ' · active' : ''}</summary>
      <p>
        Watch one page in a separate browser. For a multi-page scan, use Start check above.
        Closing this panel stops watching.
      </p>
      <label>
        Local page URL
        <input
          type="url"
          placeholder="http://localhost:3000"
          disabled={active}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setRows([]);
            setError('');
          }}
        />
      </label>
      <button
        type="button"
        disabled={!url.trim()}
        onClick={active ? stop : start}
      >
        {active ? 'Stop watching' : 'Start watching'}
      </button>
      {error && <p role="alert">{error}</p>}
      {(active || rows.length>0) && <section className="watch-progress" data-live={active} aria-label="Watch session">
        <strong role="status">{!active ? 'Watching stopped' : stats.pages ? 'Listening for browser errors' : rows.length ? 'Opening the page…' : 'Connecting to the watcher…'}</strong>
        {active && <WatchTime start={stats.start} last={stats.last} pulse={pulse}/>}
        {active && stats.pages>0 && <p>Monitoring one page until you stop. No other pages are being scanned.</p>}
        {rows.some(r=>r.kind==='navigated') && <p>Current page <code>{display(rows.filter(r=>r.kind==='navigated').at(-1)!.message)}</code></p>}
        {onScan && <button type="button" onClick={()=>{stop();onScan(url)}}>Set up multi-page scan</button>}
        <div>Navigations {stats.pages} · Script and console errors {stats.errors} · Request problems {stats.requests}</div>
        {rows.length===200 && <small>Showing the latest 200 events</small>}
      </section>}
      <div ref={log} tabIndex={0} onScroll={({currentTarget: el}) => {
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }} role="log" aria-label="Page events">
        {rows.map((r, i) => (
          <div className="tool-row" data-kind={r.kind} key={r.at + i}>
            <strong>{watchLabels.get(r.kind) ?? display(r.kind)}</strong> ·{' '}
            {new Date(r.at).toLocaleTimeString()}
            <pre>{display(r.message)}</pre>
            {r.where && <code>{display(r.where)}</code>}
          </div>
        ))}
      </div>
    </details>
  );
}
