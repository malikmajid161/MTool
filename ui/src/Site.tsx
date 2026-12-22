import { validReport } from './siteValidation';
import { useEffect, useState } from 'react';
import type { NewSiteCheck, SiteCheck, SiteEvent } from '../../contracts/site';
import { SiteForm } from './SiteForm';
import { SiteReport } from './SiteReport';
import { Header } from './Header';
import { App } from './App';
import './site.css';

const endpoint = '/api/site-checks';
const params = new URLSearchParams(location.search);

export function Home() {
  if (params.has('trace') || params.has('check')) return <App />;
  return (
    <div className="workbench site">
      <Header />
      <main>
        {params.has('site') ? (
          <Site id={params.get('site')!} />
        ) : (
          <>
            <h1>What do you want to check?</h1>
            <div className="choices">
              <a href="?site">
                <h2>Check a website</h2>
                <p>Enter an address to check links, accessibility, mobile layout and speed.</p>
              </a>
              <a href="?trace">
                <h2>Trace a failure</h2>
                <p>Compare browser, API and database evidence for a local project.</p>
              </a>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export function Site({ id = '' }: { id?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [check, setCheck] = useState<SiteCheck>();
  const [progress, setProgress] = useState<SiteEvent>();
  async function start(request: NewSiteCheck) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        setError(
          response.status === 409
            ? 'Another check is running. Try again when it finishes.'
            : 'Could not start. Check the address, permission and flow steps.',
        );
        return;
      }
      const data = await response.json();
      if (typeof data.site_check_id !== 'string' || !/^[\w-]+$/.test(data.site_check_id)) throw Error();
      location.assign('?site=' + data.site_check_id);
    } catch {
      setError('Cannot start the check. Check the local Mtool server and retry.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!id) return;
    if (!/^[\w-]+$/.test(id)) {
      setError('Invalid check address.');
      return;
    }
    const path = endpoint + '/' + id;
    let closed = false,
      sequence = 0;
    let stream: EventSource | undefined;
    let timer: number;
    let pagesDone = 0;
    async function read() {
      const current = ++sequence;
      clearTimeout(timer);
      try {
        const response = await fetch(path);
        if (!response.ok) throw Error();
        const data: SiteCheck = await response.json();
        if (closed || current !== sequence) return;
        if (!validReport(data, id)) throw Error();
        setCheck(data);
        setError('');
        if (data.status !== 'running') {
          stream?.close();
          return;
        }
        if (!stream) {
          stream = new EventSource(path + '/events');
          stream.onmessage = (e) => {
            try {
              const event: SiteEvent = JSON.parse(e.data);
              if (event.type === 'done') stream?.close();
              else if (
                typeof event.step === 'string' &&
                Number.isInteger(event.pages_done) &&
                Number.isInteger(event.pages_found)
              )
                setProgress(event);
              if (event.type === 'done' || event.pages_done > pagesDone) {
                pagesDone = event.pages_done;
                void read();
              }
            } catch {
              stream?.close();
            }
          };
          stream.onerror = () => stream?.close();
        }
        timer = window.setTimeout(read, 2500);
      } catch {
        if (!closed && current === sequence) setError('Could not load this check.');
      }
    }
    void read();
    return () => {
      closed = true;
      stream?.close();
      clearTimeout(timer);
    };
  }, [id]);
  return (
    <>
      <a href="/">Home</a>
      {id ? (
        <>
          <a href="?site">New website check</a>
          {!check && !error && <p role="status">Loading check…</p>}
          {check?.status === 'running' && progress && (
            <p role="status">
              {progress.step} · {progress.pages_done} done · {progress.pages_found} found
            </p>
          )}
          {check && <SiteReport check={check} />}
        </>
      ) : (
        <>
          <h1>Check a website</h1>
          <p>Mtool follows links on this site. It only submits forms when you add a flow.</p>
          <SiteForm start={start} busy={busy} />
        </>
      )}
      {error && (
        <p role="alert">
          {error} {id && <a href={location.href}>Retry</a>}
        </p>
      )}
    </>
  );
}
