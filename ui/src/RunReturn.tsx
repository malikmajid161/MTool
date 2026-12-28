import { useEffect, useState } from 'react';
import { ApiFailure, request } from './api';
import type { Investigation } from '../../contracts/investigation';
import { running } from './investigationRunning';

const routes = {
  review: ['health-reviews', 'review_id', 'Repository review'],
  examination: ['examinations', 'examination_id', 'Folder check'],
  site: ['site-checks', 'site_check_id', 'Website check'],
  check: ['checks', 'check_id', 'Local trace'],
  investigation: ['investigations', 'investigation_id', 'Investigation'],
  run: ['tool-runs', 'run_id', 'Tool run'],
} as const;
type Kind = keyof typeof routes;
const storageKey = 'mtool:last-run';
const changed = 'mtool:run-change';
const validId = /^[\w-]{1,128}$/;
let inlineReview = '';
const cards = new Set<string>();

export function useRunCard(kind: Kind, id?: string | null) {
  useEffect(() => {
    if (!id) return;
    const key = kind + ':' + id;
    cards.add(key);
    refreshShortcut();
    return () => { cards.delete(key); refreshShortcut(); };
  }, [kind,id]);
}

// The inline progress panel already owns a stream until the user leaves its tab.
export function trackInlineReview(id: string) {
  inlineReview = id;
  rememberRun('review', id);
  refreshShortcut();
  return () => {
    if (inlineReview !== id) return;
    inlineReview = '';
    refreshShortcut();
  };
}

// Only remember a server-issued identifier. Never save inputs, paths, URLs or results.
export function rememberRun(kind: Kind, id: string) {
  if (typeof id !== 'string' || !validId.test(id)) return;
  const value = kind + ':' + id;
  try {
    if (sessionStorage.getItem(storageKey) === value) return;
    sessionStorage.setItem(storageKey, value);
    refreshShortcut();
  } catch { /* Storage can be disabled. Leave the report itself usable. */ }
}

export function refreshShortcut() {
  window.dispatchEvent(new Event(changed));
}

function readPointer() {
  let raw: string | null;
  try { raw = sessionStorage.getItem(storageKey); } catch { return; }
  if (!raw || cards.has(raw)) return;
  const [name, id, extra] = raw.split(':');
  if (!Object.hasOwn(routes, name) || !id || !validId.test(id) || extra !== undefined) return;
  const kind = name as Kind;
  if (kind === 'review' && inlineReview === id) return;
  if (new URLSearchParams(location.search).get(kind) === id) return;
  return { kind, id, raw };
}

export function RunReturn() {
  const [pointer, setPointer] = useState(readPointer);
  useEffect(() => {
    const sync = () => setPointer(readPointer());
    const restore = (e: PageTransitionEvent) => { if (e.persisted) sync(); };
    window.addEventListener(changed, sync);
    window.addEventListener('popstate', sync);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener(changed, sync);
      window.removeEventListener('popstate', sync);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  if (!pointer) return null;
  function dismiss() {
    try {
      if (sessionStorage.getItem(storageKey) === pointer?.raw) sessionStorage.removeItem(storageKey);
    } catch { /* Hide locally if storage has since been disabled. */ }
    setPointer(undefined);
  }
  return <Shortcut key={pointer.raw} pointer={pointer} dismiss={dismiss}/>;
}

const labels = { running:'Running', finished:'Finished', error:'Error', stopped:'Stopped' };
type Status = keyof typeof labels | 'pending' | 'unavailable';
type Pointer = NonNullable<ReturnType<typeof readPointer>>;

function Shortcut({pointer, dismiss}: {pointer:Pointer; dismiss:()=>void}) {
  const {kind, id} = pointer;
  const [endpoint, field, label] = routes[kind];
  const [status, setStatus] = useState<Status>('pending');
  useEffect(() => {
    const stop = new AbortController();
    const path = '/api/' + endpoint + '/' + id;
    let stream: EventSource | undefined;
    let timer: number | undefined;
    function retry() {
      stream?.close();
      window.clearTimeout(timer);
      if (!stop.signal.aborted) timer = window.setTimeout(check, 8000);
    }
    async function check() {
      try {
        const data = await request<Record<string, unknown> & Investigation>(path, {
          cache: 'no-store', signal: AbortSignal.any([stop.signal, AbortSignal.timeout(10000)])
        });
        if (stop.signal.aborted) return;
        if (data[field] !== id || typeof data.status !== 'string' || !Object.hasOwn(labels, data.status)) {
          setStatus('unavailable');
          return;
        }
        const status = kind === 'investigation' && running(data) ? 'running' : data.status;
        setStatus(status);
        if (status !== 'running') return;
        if (typeof EventSource === 'undefined') return retry();
        // The server replays events. Only a fresh report can confirm the final state.
        const source = stream = new EventSource(path + '/events');
        source.onmessage = event => {
          if (stop.signal.aborted || stream !== source) return;
          try { if (JSON.parse(event.data)?.type !== 'done') return; } catch { return; }
          source.close();
          stream = undefined;
          void check();
        };
        source.onerror = () => {
          if (stop.signal.aborted || stream !== source) return;
          // A dropped event stream does not invalidate the last report. Poll again.
          retry();
        };
      } catch (error) {
        if (stop.signal.aborted) return;
        if (error instanceof ApiFailure && error.status === 404 && error.code === 'not_found') {
          dismiss();
          return;
        }
        setStatus('unavailable');
        retry();
      }
    }
    setStatus('pending');
    void check();
    return () => { stop.abort(); stream?.close(); window.clearTimeout(timer); };
  }, [pointer]);

  const href = (kind === 'run' ? '?tools&run=' : '?' + kind + '=') + id;
  return <section className="run-return" data-running={status === 'running'} aria-label="Recent run">
    <div><strong>{label}</strong>
      <span role="status">{status === 'pending' ? 'Checking statusâ€¦' : status === 'unavailable' ? 'Status unavailable' : labels[status]}</span>
    </div>
    <a href={href}>{status === 'running' ? 'View progress' : 'Open report'}</a>
    <button type="button" aria-label="Dismiss shortcut" title="Dismiss shortcut" onClick={dismiss}>Ã—</button>
  </section>;
}
