import { useEffect, useState } from 'react';
import type { SiteCheckListItem } from '../../contracts/site';

export function Layers() {
  return (
    <svg
      className="layers"
      viewBox="0 0 500 356"
      role="img"
      aria-label="A request passes from the browser through the API to the database"
    >
      <defs>
        <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r="1" fill="var(--control)" opacity=".45" />
        </pattern>
        <g id="plate" strokeLinejoin="round" strokeWidth="2">
          <path d="M0 0H222V148H0Z" fill="var(--surface)" />
          <path d="M0 148H222V162H0Z" fill="var(--bg)" />
          <path d="M222 0L234 8V162H222Z" fill="var(--line)" />
        </g>
      </defs>
      <rect width="500" height="356" fill="url(#dots)" />
      <g stroke="var(--accent)" fill="none">
        <path strokeDasharray="4 5" d="M148 26V216M47 98V287M357 98V287M256 170V344" opacity=".65" />
        <g transform="translate(148 202) matrix(.94 .32 -.68 .46 0 0)">
          <use href="#plate" />
          {[0, 1, 2, 3].map((i) => (
            <g key={i} transform={'translate(22 ' + (20 + i * 28) + ')'}>
              <rect width="178" height="20" fill="var(--bg)" />
              <rect width="18" height="20" fill="var(--accent)" />
              <path d="M32 10h42m12 0h16m12 0h48" strokeWidth="4" />
            </g>
          ))}
        </g>
        <g transform="translate(148 112) matrix(.94 .32 -.68 .46 0 0)">
          <use href="#plate" />
          <path d="M10 12H212V138H10Z" fill="var(--accent)" />
          <g stroke="var(--on-accent)" strokeWidth="3">
            <path d="M74 48L44 74L74 100M148 48L178 74L148 100M124 36L98 112" strokeWidth="7" />
            <path d="M12 28H54V38M210 120H168V110M12 120H54V110M210 28H168V38" />
          </g>
        </g>
        <g transform="translate(148 22) matrix(.94 .32 -.68 .46 0 0)">
          <use href="#plate" />
          <path d="M0 26H222" strokeWidth="2" />
          {[12, 24, 36].map((x) => (
            <circle key={x} cx={x} cy="13" r="3" fill="var(--accent)" />
          ))}
          <path d="M60 13H206" strokeWidth="6" stroke="var(--line)" />
          <rect x="16" y="42" width="82" height="88" fill="var(--bg)" />
          <path d="M17 120L44 76L62 96L76 82L97 118V129H17Z" fill="var(--accent)" />
          <circle cx="79" cy="61" r="9" fill="var(--accent)" />
          <path d="M114 52H204M114 72H188M114 86H172" strokeWidth="7" />
          <rect x="114" y="105" width="48" height="18" fill="var(--accent)" />
        </g>
        {['Browser', 'API', 'Database'].map((name, i) => (
          <g key={name} transform={'translate(356 ' + (94 + i * 90) + ')'}>
            <path d="M0 0L22 -18H48" />
            <circle r="4" fill="var(--surface)" strokeWidth="2" />
            <text x="54" y="-14" fill="var(--ink)" stroke="none" fontFamily="IBM Plex Mono" fontSize="14">
              {name}
            </text>
          </g>
        ))}
        <path d="M112 125V301" strokeWidth="2" strokeDasharray="3 5" />
        <circle
          className="packet"
          cx="112"
          cy="125"
          r="7"
          fill="var(--accent)"
          stroke="var(--surface)"
          strokeWidth="3"
        />
      </g>
    </svg>
  );
}

function Recent() {
  const [items, setItems] = useState<SiteCheckListItem[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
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
        <h2>Recent website checks</h2>
        {items && items.length > 3 && (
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
      ) : (
        <ul>
          {(expanded ? items : items.slice(0, 3)).map((item) => (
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
              <span aria-hidden="true">→</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Landing() {
  return (
    <>
      <section className="intro">
        <div>
          <p className="mono">Website checks &amp; failure tracing</p>
          <h1>
            Find where <br />
            things <em>break.</em>
          </h1>
          <p>
            Scan a website for issues visitors can see, or trace a local failure from the browser to the
            database.
          </p>
          <nav aria-label="Start a check">
            <a href="?site">
              Check a website <span aria-hidden="true">→</span>
            </a>
            <a href="?trace">Trace a failure</a>
          </nav>
        </div>
        <Layers />
      </section>
      <Recent />
    </>
  );
}
export function DeviceScan() {
  return (
    <svg
      viewBox="0 0 320 196"
      className="layers"
      role="img"
      aria-label="Website layout checked at desktop and phone widths"
    >
      <defs>
        <pattern id="grid" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r="1" fill="var(--control)" opacity=".5" />
        </pattern>
      </defs>
      <rect width="320" height="196" fill="url(#grid)" />
      <g stroke="var(--accent)" strokeWidth="2" fill="var(--surface)">
        <rect x="22" y="16" width="240" height="150" rx="4" />
        <path d="M22 38H262" />
        {[34, 42, 50].map((x) => (
          <circle cx={x} key={x} cy="27" r="1" />
        ))}
        <path d="M42 62H123M42 78H106M42 94H88" strokeWidth="6" />
        <rect x="42" y="118" width="60" height="20" fill="var(--accent)" />
        <rect x="146" y="56" width="94" height="82" fill="var(--bg)" />
        <path d="M147 127L176 88L194 110L215 83L240 116V138H147Z" fill="var(--accent)" />
        <circle cx="198" cy="74" r="8" fill="var(--accent)" />
        <rect x="218" y="54" width="76" height="128" rx="6" />
        <path d="M244 62H268M244 174H268" />
        <rect x="230" y="74" width="52" height="38" fill="var(--bg)" />
        <path d="M230 108L245 88L256 101L266 92L282 108V112H230Z" fill="var(--accent)" />
        <path d="M230 124H282M230 134H268M230 144H274" strokeWidth="4" />
        <rect x="230" y="154" width="32" height="8" fill="var(--accent)" />
        <path className="scan-line" strokeDasharray="5 3" d="M8 44H312" />
      </g>
    </svg>
  );
}
