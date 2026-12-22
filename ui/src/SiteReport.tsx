import { useState } from 'react';
import type { SiteCheck } from '../../contracts/site';

function Shot({ src, label }: { src: string | null; label: string }) {
  return (
    <div>
      {label}
      {src && /^\/api\/site-checks\/[\w-]+\/screenshots\/[\w-]+$/.test(src) ? (
        <a href={src}>
          <img loading="lazy" alt={label + ' screenshot'} src={src} />
        </a>
      ) : (
        <p>Screenshot unavailable</p>
      )}
    </div>
  );
}

export function SiteReport({ check }: { check: SiteCheck }) {
  const [category, setCategory] = useState('');
  const [severity, setSeverity] = useState('');
  const [pageId, setPage] = useState('');
  const page = check.pages.find((p) => p.page_id === pageId);
  const findings = check.findings.filter(
    (f) =>
      (!category || category === f.category) &&
      (!severity || severity === f.severity) &&
      (!pageId || f.page_ids.includes(pageId)),
  );
  const { pages, problems, warnings, notes } = check.counts;
  const address = (id: string) => check.pages.find((p) => p.page_id === id)?.url ?? id;
  return (
    <>
      <header className="report-title">
        <span className="eyebrow">Website check / {check.status}</span>
        <h1>{check.summary}</h1>
        <p className="mono">{check.url}</p>
        {check.error && <p role="alert">{check.error}</p>}
        {check.status === 'finished' && (
          <>
            <p className="totals">
              <span>
                <b>{pages}</b> page{pages === 1 ? '' : 's'}
              </span>
              <span>
                <b>{problems}</b> problem{problems === 1 ? '' : 's'}
              </span>
              <span>
                <b>{warnings}</b> warning{warnings === 1 ? '' : 's'}
              </span>
              <span>
                <b>{notes}</b> note{notes === 1 ? '' : 's'}
              </span>
            </p>
            {problems === 0 && !check.summary.startsWith('No problems found in the ') && (
              <p>No problems found in the pages checked</p>
            )}
          </>
        )}
      </header>
      <div className="report-layout">
        <aside className="inputs filters">
          <h2>Filter findings</h2>
          <label>
            Page
            <select aria-label="Page" value={pageId} onChange={(e) => setPage(e.target.value)}>
              <option value="">All pages</option>
              {check.pages.map((p) => (
                <option key={p.page_id} value={p.page_id}>
                  {p.url}
                </option>
              ))}
            </select>
          </label>
          {(['category', 'severity'] as const).map((key) => (
            <label key={key}>
              {key === 'category' ? 'Category' : 'Severity'}
              <select
                value={key === 'category' ? category : severity}
                onChange={(e) => (key === 'category' ? setCategory : setSeverity)(e.target.value)}
              >
                <option value="">All</option>
                {[...new Set(check.findings.map((f) => f[key]))].map((v) => (
                  <option key={v} value={v}>
                    {v.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="button"
            disabled={!pageId && !category && !severity}
            onClick={() => {
              setPage('');
              setCategory('');
              setSeverity('');
            }}
          >
            Reset filters
          </button>
        </aside>
        <div className="report-body">
          {page && (
            <section>
              <h2>{page.title || page.url}</h2>
              <p>
                {page.url} · HTTP {page.status ?? 'unavailable'} {page.error}
              </p>
              <div className="shots">
                <Shot label="Desktop" src={page.screenshots.desktop} />
                <Shot label="Mobile" src={page.screenshots.mobile} />
              </div>
              <dl>
                {Object.entries(page.metrics).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k.replaceAll('_', ' ')}</dt>
                    <dd>{v ?? 'Unavailable'}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {check.status === 'running' &&
            !page &&
            check.pages.map((p) => (
              <button key={p.page_id} onClick={() => setPage(p.page_id)}>
                {p.url}
              </button>
            ))}
          {!findings.length && !!check.findings.length && <p>No findings match these filters.</p>}
          {findings.map((f) => (
            <article key={f.id} data-level={f.severity}>
              <strong>
                <span>{f.severity}</span> · {f.category.replaceAll('_', ' ')} · {f.occurrences} occurrence
                {f.occurrences === 1 ? '' : 's'}
              </strong>
              <h2>{f.title}</h2>
              <p>{f.impact}</p>
              <p className="fix-note">
                <b>Suggested fix</b> {f.fix}
              </p>
              <h3>Evidence</h3>
              {f.evidence
                .filter((e) => !pageId || e.page_id === pageId)
                .map((e, i) => (
                  <pre key={i}>
                    {address(e.page_id)}
                    {'\n'}
                    {e.text}
                  </pre>
                ))}
              {pageId && !f.evidence.some((e) => e.page_id === pageId) && (
                <p>No sample retained for this page.</p>
              )}
            </article>
          ))}
          {check.flows.map((f, i) => (
            <article key={i}>
              <h2>
                {f.name} · {f.outcome}
              </h2>
              <ol>
                {f.steps.map((s, j) => (
                  <li key={j}>
                    {s.label} · {s.outcome.replace('_', ' ')} · {s.duration_ms} ms {s.message}
                  </li>
                ))}
              </ol>
              {f.screenshot && <Shot label="Flow" src={f.screenshot} />}
            </article>
          ))}
          {!!check.limits.length && (
            <section className="coverage">
              <h2>What this check did not cover</h2>
              <ul>
                {check.limits.map((limit, i) => (
                  <li key={i}>{limit}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
