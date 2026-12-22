import { useEffect, useState } from 'react';
import './landing.css';
type Report = { label: string; href: string; summary: string; started_at: string };

function Recent({ local }: { local: boolean }) {
  const [items, setItems] = useState<Report[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState('');
  const matches = items?.filter((item) =>
    (item.label + ' ' + item.summary).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(local ? '/api/checks' : '/api/site-checks', { signal: controller.signal })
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
            typeof item.summary !== 'string' ||
            typeof item.started_at !== 'string' ||
            !Number.isFinite(Date.parse(item.started_at))
          )
            throw Error();
          return {
            label,
            href: (local ? '?check=' : '?site=') + id,
            summary: item.summary,
            started_at: item.started_at,
          };
        });
        if (!controller.signal.aborted) setItems(reports);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt, local]);
  return (
    <div className="recent">
      <div>
        {!!items?.length && (
          <input
            type="search"
            aria-label={local ? 'Search local traces' : 'Search website checks'}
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
        <p>Your first {local ? 'local trace' : 'website report'} will appear here.</p>
      ) : !matches?.length ? (
        <p role="status">
          No matching checks. <button onClick={() => setQuery('')}>Clear search</button>
        </p>
      ) : (
        <>
          <ul>
            {(expanded ? matches : matches.slice(0, 3)).map((item) => (
              <li key={item.href}>
                <a href={item.href}>{item.label}</a>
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
    </div>
  );
}

export function Landing() {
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
          <h1>
            See where your
            <br />
            software breaks.
          </h1>
          <p>
            Check a website for problems visitors encounter, or trace a failure through your browser, API and
            database.
          </p>
          <nav aria-label="Start a check">
            <a href="?site">
              Check a website <span aria-hidden="true">→</span>
            </a>
            <a href="?trace">Trace a failure</a>
          </nav>
        </div>
      </section>
      <section className="activity">
        <h2>Recent activity</h2>
        <div className="switcher" role="group" aria-label="Report type">
          <button aria-pressed={!local} onClick={() => setLocal(false)}>
            Website checks
          </button>
          <button aria-pressed={local} onClick={() => setLocal(true)}>
            Local traces
          </button>
        </div>
        <Recent local={local} key={String(local)} />
      </section>
    </>
  );
}
