import {StepInfo} from './SourceList';
import {rememberRun,trackInlineReview} from './RunReturn';
import { useEffect, useRef, useState } from 'react';
import type { HealthEvent, HealthReview } from '../../contracts/health';
import { ApiFailure, request } from './api';

export function useReview(id: string, startedHere = false) {
  const [data, setData] = useState<HealthReview>();
  const [error, setError] = useState('');
  const [missingId, setMissingId] = useState('');
  const [events, setEvents] = useState<HealthEvent[]>([]);
  const [interrupted, setInterrupted] = useState(false);
  const [revision, retry] = useState(0);

  useEffect(() => {
    setEvents([]);
    setData(undefined);
    setError('');
    setMissingId('');
    setInterrupted(false);
    if (!id) return;
    if (!/^[\w-]+$/.test(id)) {
      setError('Invalid report address.');
      return;
    }
    const url = '/api/health-reviews/' + id;
    const controller = new AbortController();
    let source: EventSource | undefined;
    let timer: number | undefined;
    let finished = false;
    let fetching = false;
    let refreshPending = false;
    let ended = false;
    let poll = startedHere;
    const seen = new Set<string>();
    function connect() {
      if (source || ended || typeof EventSource === 'undefined') return;
      let stream: EventSource;
      try { stream = source = new EventSource(url + '/events'); }
      catch { ended = true; return; } // The report endpoint still works without a stream.
      stream.onopen = () => setInterrupted(false);
      stream.onerror = () => {
        if (!ended && !finished) setInterrupted(true);
      };
      stream.onmessage = message => {
        if (finished || ended || controller.signal.aborted) return;
        let event: HealthEvent;
        try { event = JSON.parse(message.data); } catch { return; }
        if (!event) return;
        if (event.type === 'done') {
          ended = true;
          stream.close();
          void refresh();
          return;
        }
        if (event.type !== 'progress' || typeof event.step !== 'string' ||
            typeof event.at !== 'string' || !Number.isFinite(Date.parse(event.at))) return;
        setInterrupted(false);
        const key = event.at + event.step;
        if (seen.has(key)) return;
        seen.add(key);
        setEvents(previous => [...previous.slice(-199), event]);
      };
    }
    async function refresh() {
      if (fetching) { refreshPending = true; return; }
      window.clearTimeout(timer);
      fetching = true;
      try {
        const review = await request<HealthReview>(url, {
          cache:'no-store',
          signal:AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
        });
        if (controller.signal.aborted) return;
        if (review.review_id !== id || typeof review.project !== 'string' ||
            !['running','finished','error'].includes(review.status) ||
            typeof review.summary !== 'string' ||
            ![review.areas,review.problems,review.limits,review.experts].every(Array.isArray))
          throw Error('Unknown report format.');
        finished = review.status !== 'running';
        setData(review);
        setError('');
        if (finished) source?.close();
        else {
          if (!poll) rememberRun('review', id);
          poll = true;
          connect();
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiFailure && cause.status === 404 && cause.code === 'not_found') {
          finished = true;
          source?.close();
          setData(undefined);
          setMissingId(id);
          setError('This report is no longer available. Start a new review to check the repository again.');
        } else setError('Cannot confirm review status. Check the server connection.');
      } finally {
        fetching = false;
        if (!finished && !controller.signal.aborted && (poll || refreshPending)) {
          timer = window.setTimeout(refresh, refreshPending ? 0 : 1500);
          refreshPending = false;
        }
      }
    }
    const leave = startedHere ? trackInlineReview(id) : undefined;
    if (startedHere) connect();
    void refresh();
    return () => {
      controller.abort();
      leave?.();
      window.clearTimeout(timer);
      source?.close();
    };
  }, [id, revision, startedHere]);

  const current = data?.review_id === id ? data : undefined;
  return {data:current, events, interrupted, error, retry,
    active:!!id && missingId !== id && (!current || current.status === 'running')};
}

type Review = ReturnType<typeof useReview>;
export function ReviewStream({review, id, inline=false}: {review:Review; id:string; inline?:boolean}) {
  const {data, events, interrupted, error, active} = review;
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [now, tick] = useState(Date.now);
  const latest = events.at(-1);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  useEffect(() => {
    if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [latest]);
  const start = Date.parse(data?.started_at ?? '');
  const elapsed = Math.max(0, Math.floor((now - start)/1000));
  const age = Math.floor((now - (latest ? Date.parse(latest.at) : start))/1000);
  return <section className="review-stream" aria-label="Review activity" data-active={active && !error}
    data-review={error || (active && interrupted) ? 'offline' : data?.status || 'pending'}>
    <div className="stream-summary">
      <div className="stream-caption">
        <strong>{error ? 'Status unavailable' : !data ? 'Request sent' : data.status === 'running' ? 'Review running' : data.status === 'error' ? 'Review error' : 'Review finished'}</strong>
        {active && Number.isFinite(elapsed) && <span role="timer">{Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,'0')} elapsed</span>}
      </div>
      <p role="status">{error || (active ? latest?.step || data?.summary || 'Waiting for server confirmation…' : data?.summary)}</p>
      {active && !error && <div className="stream-track" aria-hidden="true"><i /></div>}
      {active && interrupted && <p>Stream interrupted. Checking report status while reconnecting.</p>}
      {active && age >= 15 && <small>No new step for {age}s. Waiting for the server.</small>}
      {inline && (active || data) && <a href={'?review=' + encodeURIComponent(id)}>Open repository report</a>}
    </div>
    <div className="stream-history">
      <strong>Step history</strong>
      <div role="log" aria-label="Review steps" aria-live="off" tabIndex={0} ref={log}
        onScroll={e=>{const el=e.currentTarget; follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<24;}}>
        {!events.length && <small>{active?'Waiting for the first step…':'No steps received during this session.'}</small>}
        {events.map((event,i)=><div key={event.at+event.step}>
          <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString([], {hour12:false})}</time>
          <StepInfo step={event.step} at={event.at} next={events[i+1]?.at} project={data?.project || id}/>
        </div>)}
      </div>
    </div>
  </section>;
}
