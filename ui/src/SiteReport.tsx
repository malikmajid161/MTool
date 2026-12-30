import { useState } from 'react';
import type { SiteCheck } from '../../contracts/site';

export function Shot({ src, label }: { src: string | null; label: string }) {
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
  const [showFilters, setShowFilters] = useState(false);
  const [category, setCategory] = useState('');
  const [severity, setSeverity] = useState('');
  const [pageId, setPage] = useState('');
  const page = check.pages.find((p) => p.page_id === pageId);
  const gallery=!page && new URLSearchParams(location.search).get("view")==="all";
  const index=check.pages.findIndex(p=>p.page_id===pageId);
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
        {Number.isFinite(Date.parse(check.started_at)) && (
          <time dateTime={check.started_at}> · {new Date(check.started_at).toLocaleString()}</time>
        )}
        {check.status === 'finished' ? (
          <>
            <h1>Website check results</h1>
            <p className="report-summary">{check.summary}</p>
          </>
        ) : (
          <h1>{check.summary}</h1>
        )}
        <p className="mono">{check.recheck ? check.recheck.project+' · temporary server' : check.url}</p>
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
        <button
          className="filter-toggle"
          aria-controls="report-filters"
          aria-expanded={showFilters}
          onClick={() => setShowFilters(!showFilters)}
        >
          {showFilters ? 'Hide filters' : 'Filter findings'}
          {(category || severity || pageId) && ' · Active'}
        </button>
        <aside id="report-filters" className="inputs filters">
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
          {check.status==='finished' && check.pages.length>0 && <nav className="capture-pages" aria-label="Report views">
            <a className="editor-jump" href={'?site='+encodeURIComponent(check.site_check_id)+(gallery?'':'&view=all')}>{gallery?'Page list':'View all pages'}</a>
            {findings.length>0 && <a href={'#issue-'+findings[0].id}>View findings ({findings.length})</a>}
          </nav>}
          {!findings.length && !!check.findings.length && <p>No findings match these filters.</p>}
          {findings.map((f) => (
            <article id={"issue-"+f.id} key={f.id} data-level={f.severity}>
              <strong>
                <span>{f.severity}</span> · {f.category.replaceAll('_', ' ')} · {f.occurrences} occurrence
                {f.occurrences === 1 ? '' : 's'}
              </strong>
              <h2>{f.title}</h2>
              <p>
                <b>Impact</b> {f.impact}
              </p>
              <p className="fix-note">
                <b>Suggested fix</b> {f.fix}
              </p>
              <h3>Evidence</h3>
              {!f.evidence.length && !pageId && <p>No sample retained.</p>}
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
          {check.status === 'finished' && !gallery && !page && check.pages.length > 0 && (
            <section className="page-index">
              <h2>Pages checked</h2>
              <p>Open a page to see its screenshots, timing and findings. Each page has separate desktop and mobile views.</p>
              <div>
                {check.pages.map((p) => (
                  <button
                    key={p.page_id}
                    onClick={() => {
                      setCategory('');
                      setSeverity('');
                      setShowFilters(false);
                      setPage(p.page_id);
                    }}
                  >
                    <span>{p.url}</span>
                    <small>{p.status === null ? 'No HTTP response' : 'HTTP ' + p.status}</small>
                    <small>
                      {p.metrics.load_ms == null ? 'Load time unavailable' : p.metrics.load_ms + ' ms'}
                    </small>
                    <b aria-hidden="true">→</b>
                  </button>
                ))}
              </div>
            </section>
          )}
          {(page?[page]:gallery?check.pages:[]).map((page,n)=>(
            <section key={page.page_id} className="captured-screen">
              {gallery?<strong>Page {n+1} of {check.pages.length}</strong>:<nav aria-label="Captured pages" className="capture-pages">
                <button onClick={() => setPage('')}>All checked pages</button>
                <button disabled={index<=0} onClick={()=>setPage(check.pages[index-1].page_id)}>Previous page</button>
                <strong aria-live="polite">Page {index+1} of {check.pages.length}</strong>
                <button disabled={index>=check.pages.length-1} onClick={()=>setPage(check.pages[index+1].page_id)}>Next page</button>
              </nav>}
              <h2>{page.title || page.url}</h2>
              <p>
                {page.url} · HTTP {page.status ?? 'unavailable'} {page.error}
              </p>
              {check.findings.filter(f=>f.page_ids.includes(page.page_id)).map(f=>
                <p key={f.id} data-level={f.severity}>{findings.includes(f)?<a href={'#issue-'+f.id}>{f.severity} · {f.title}</a>:f.severity+' · '+f.title+' (filtered)'}</p>)}
              {!check.findings.some(f=>f.page_ids.includes(page.page_id)) && <p>No findings recorded for this page.</p>}
              {page.controls && <section className="review-scope" aria-label="Controls found">
                <strong>On this page</strong>
                <p>{page.controls.links} links · {page.controls.buttons} buttons · {page.controls.forms} forms · {page.controls.fields} fields</p>
                <small>Desktop inventory. {page.interactions ? 'Automatic clicks run offline. Form tests use copies of fields without submitting data.' : 'No automatic interaction log for this capture.'}</small>
              </section>}
              {!!page.interactions?.length && <section className="action-log">
                {page.interactions.filter(row=>row.state==='problem').map((row,i)=><article key={i}>
                  <strong>{row.label}</strong><p>{row.detail}</p>
                  {row.shot && <Shot src={row.shot} label="Click target highlighted in red" />}
                </article>)}
                <details open><summary>Control log ({page.interactions.length})</summary>
                  {page.interactions.map((row,i)=><div className="control-row" key={i}>
                    <strong>{row.label}</strong><span>{row.state} · {row.detail}</span>
                  </div>)}
                </details>
              </section>}
              <p className="capture-note">Saved screenshots from the check started <time dateTime={check.started_at}>{new Date(check.started_at).toLocaleString()}</time></p>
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
          ))}
          {check.status === 'running' &&
            !page &&
            check.pages.map((p) => (
              <button key={p.page_id} onClick={() => setPage(p.page_id)}>
                {p.url}
              </button>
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
