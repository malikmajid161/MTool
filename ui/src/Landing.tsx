import {hasBundledShop} from './bundled';
import { useEffect, useState } from 'react';
import { verdictNames } from './CheckResult';
import './landing.css';
type Report = {
  status: 'running' | 'finished' | 'error';
  label: string;
  counts?: {pages:number;problems:number;warnings:number};
  verdict?: string;
  href: string;
  summary: string;
  started_at: string;
};

function Recent({ local,onLatest }: { local: boolean;onLatest:(item:Report|undefined)=>void }) {
  const [items, setItems] = useState<Report[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState('');
  const matches = items?.filter((item) =>
    (item.label + ' ' + item.summary + ' ' + item.status + ' ' + (item.verdict ?? ''))
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      if(local && await hasBundledShop(controller.signal)) return Response.json([]);
      return fetch(local ? '/api/checks' : '/api/site-checks', { signal: controller.signal });
    })()
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!Array.isArray(data)) throw Error();
        const reports = data.map((item) => {
          const id = local ? item?.check_id : item?.site_check_id;
          const label = local ? item?.build : item?.url;
          if (
            typeof id !== 'string' ||
            !/^[\w-]+$/.test(id) ||
            typeof label !== 'string' ||
            !['running', 'finished', 'error'].includes(item.status) ||
            typeof item.summary !== 'string' ||
            typeof item.started_at !== 'string' ||
            !Number.isFinite(Date.parse(item.started_at))
          )
            throw Error();
          return {
            status: item.status,
            counts: !local && ['pages','problems','warnings'].every(k=>Number.isSafeInteger(item.counts?.[k]) && item.counts[k]>=0)?item.counts:undefined,
            verdict:
              local && typeof item.verdict === 'string' && Object.hasOwn(verdictNames, item.verdict)
                ? verdictNames[item.verdict as keyof typeof verdictNames]
                : undefined,
            label,
            href: (local ? '?check=' : '?site=') + id,
            summary: item.summary,
            started_at: item.started_at,
          };
        });
        if (!controller.signal.aborted && !local) onLatest(reports.find(r=>r.status==='finished'&&r.counts));
        if (!controller.signal.aborted)
          setItems(reports.sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running')));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt, local,onLatest]);
  return (
    <div className="recent">
      <div>
        {!!items?.length && (
          <input
            type="search"
            aria-label={local ? 'Search local traces' : 'Search website checks'}
            placeholder="Search by name or status…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {matches && matches.length > 3 && (
          <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show fewer' : 'View all'}
          </button>
        )}
      </div>
      {error ? (
        <p role="alert">
          Could not load checks.{' '}
          <button
            onClick={() => {
              setError(false);
              retry(attempt + 1);
            }}
          >
            Retry
          </button>
        </p>
      ) : !items ? (
        <p role="status">Loading checks…</p>
      ) : !items.length ? (
        <p className="empty-history">
          Your first {local ? 'local trace' : 'website report'} will appear here.
        </p>
      ) : !matches?.length ? (
        <p role="status">
          No matching checks. <button onClick={() => setQuery('')}>Clear search</button>
        </p>
      ) : (
        <>
          <ul>
            {(expanded ? matches : matches.slice(0, 3)).map((item) => (
              <li key={item.href}>
                <a href={item.href}>
                  <b>{item.label}</b>{' '}
                  <span>
                    <strong className={item.status}>
                      {item.verdict ?? item.status[0].toUpperCase() + item.status.slice(1)}
                    </strong>{' '}
                    {item.summary}
                  </span>{' '}
                  <time dateTime={item.started_at}>
                    {new Date(item.started_at).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </time>{' '}
                  <span>Open →</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Guide({latest}:{latest?:Report}) {
  return (
    <section className="guide" aria-labelledby="guide-title">
      <div>
        <h2 id="guide-title">What can you check?</h2>
        <h3>
          <a href="?site">A website ↗</a>
        </h3>
        <p>
          Enter a URL you have permission to test. Review broken links, slow pages and accessibility issues
          alongside desktop and mobile screenshots.
        </p>
        <h3>
          <a href="?trace">A local project ↗</a>
        </h3>
        <p>
          Compare a working case with a changed input. Follow the values through your app and test which input
          triggers the failure.
        </p>
      </div>
      <div className="report-preview">
        {latest?.counts ? <>
          <span className="eyebrow">Last completed website check</span>
          <h3>{latest.label}</h3>
          <time dateTime={latest.started_at}>{new Date(latest.started_at).toLocaleString()}</time>
          <dl>
           <div><dt>Pages</dt><dd>{latest.counts.pages}</dd></div>
           <div><dt>Problems</dt><dd>{latest.counts.problems}</dd></div>
           <div><dt>Warnings</dt><dd>{latest.counts.warnings}</dd></div>
          </dl>
          <p>{latest.summary}</p>
          <a href={latest.href}>Open full report →</a>
        </> : <>
          <span className="eyebrow">Your first website check</span>
          <h3>Start with a page you own</h3>
          <p>Enter the address, confirm permission and choose how many pages to check. You can also record a flow to test a specific task.</p>
          <a href="?site">Set up a website check →</a>
        </>}
      </div>
    </section>
  );
}
export function Landing() {
  const [latest,setLatest]=useState<Report>();
  const [local, setLocal] = useState(false);
  return (
    <>
      <section className="summit">
        <div className="horizon" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className="pitch">
          <div className="stage-path" aria-hidden="true">
            Browser <i /> API <i /> Database
          </div>
          <h1>
            Find the failure.
            <br />
            Test the fix.
          </h1>
          <p>
            Find broken links and slow pages, or trace a bug from the browser to the database and review a
            tested fix.
          </p>
          <nav aria-label="Start a check">
            <a href="?site">
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" />
                <ellipse cx="12" cy="12" rx="4" ry="9" />
                <path d="M3 12h18" />
              </svg>
              Check a website
            </a>
            <a href="?trace">
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M2 12h5l3-9 4 18 3-9h5" />
              </svg>
              Trace a failure
            </a>
          </nav>
          <a className="jump" href="#activity">
            Recent activity
          </a>
        </div>
      </section>
      <Guide latest={latest} />
      <section className="fix-steps">
        <div>
          <h2>From a failed check to a tested fix</h2>
          <ol>
            <li>
              <h3>Find the trigger</h3>
              <p>Mtool tests different inputs and records when the failure disappears.</p>
            </li>
            <li>
              <h3>Test a change</h3>
              <p>
                Review the code and run a change in a temporary copy. Mtool restores the original code to see
                if the failure returns.
              </p>
            </li>
            <li>
              <h3>Approve the plan</h3>
              <p>
                Project files change only after you approve the exact plan. Review the new results, download
                the report or undo the fix.
              </p>
            </li>
          </ol>
        </div>
      </section>
      <section id="activity" className="activity">
        <h2>Recent activity</h2>
        <div className="switcher" role="group" aria-label="Report type">
          <button aria-pressed={!local} onClick={() => setLocal(false)}>
            Website checks
          </button>
          <button aria-pressed={local} onClick={() => setLocal(true)}>
            Local traces
          </button>
        </div>
        <Recent onLatest={setLatest} local={local} key={String(local)} />
      </section>
    </>
  );
}
