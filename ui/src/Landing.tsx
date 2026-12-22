import { useEffect, useState } from 'react';
import type { SiteCheckListItem } from '../../contracts/site';

function Recent() {
  const [items, setItems] = useState<SiteCheckListItem[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState('');
  const matches = items?.filter((item) =>
    (item.url + ' ' + item.summary).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/site-checks', { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (
          !Array.isArray(data) ||
          !data.every(
            (item) =>
              typeof item?.url === 'string' &&
              typeof item.summary === 'string' &&
              typeof item.site_check_id === 'string' &&
              /^[\w-]+$/.test(item.site_check_id) &&
              ['running', 'finished', 'error'].includes(item.status) &&
              typeof item.started_at === 'string' &&
              Number.isFinite(Date.parse(item.started_at)),
          )
        )
          throw Error();
        if (!controller.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt]);
  return (
    <section className="recent">
      <div>
        <h2>Recent checks</h2>
        {!!items?.length && (
          <input
            type="search"
            aria-label="Search website checks"
            placeholder="Search checks…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {matches && matches.length > 3 && (
          <button onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : 'View all'}</button>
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
        <p>Your first website report will appear here.</p>
      ) : !matches?.length ? (
        <p role="status">
          No matching checks. <button onClick={() => setQuery('')}>Clear search</button>
        </p>
      ) : (
        <>
          <div className="columns">
            <span>Website</span>
            <span>Summary</span>
            <span>Started</span>
          </div>
          <ul>
            {(expanded ? matches : matches.slice(0, 3)).map((item) => (
              <li key={item.site_check_id}>
                <a href={'?site=' + item.site_check_id}>{item.url}</a>
                <span>{item.summary}</span>
                <time dateTime={item.started_at}>
                  {new Date(item.started_at).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </time>
                <span aria-hidden="true">↗</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function Landing() {
  return (
    <>
      <section className="intro">
        <div>
          <p className="mono">Mtool / Diagnostics</p>
          <h1>
            Find the break.
            <br />
            See the evidence.
          </h1>
          <p>Check a live website or follow a local failure across the browser, API and database.</p>
          <nav aria-label="Start a check">
            <a href="?site">
              Check a website <span aria-hidden="true">→</span>
            </a>
            <a href="?trace">Trace a failure</a>
          </nav>
        </div>
        <div className="optics" aria-hidden="true">
          <i />
        </div>
      </section>
      <Recent />
    </>
  );
}
