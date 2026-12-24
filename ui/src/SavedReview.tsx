import { ToolchainSetup } from './ToolchainSetup';
import { ProjectSetup } from './ProjectSetup';
import { examine } from './ExaminationReport';
import { RunRepositoryReview } from './RunRepositoryReview';
import { useState, useEffect, useRef } from 'react';
import type { HealthReview } from '../../contracts/health';
import { request } from './api';
import { Findings } from './ReportDetails';

export function SavedReview({ id }: { id: string }) {
  const [data, setData] = useState<HealthReview>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const [progress, setProgress] = useState('');
  const fetching = useRef(false);
  useEffect(() => {
    if (data?.review_id !== id || data.status !== 'running') return;
    const timer = window.setInterval(() => { if (!fetching.current) retry(n => n + 1); }, 1500);
    const stream = new EventSource('/api/health-reviews/' + encodeURIComponent(id) + '/events');
    stream.onmessage = event => {
      try {
        const update = JSON.parse(event.data);
        if (typeof update.step === 'string') setProgress(update.step);
        if (update.type === 'done') { stream.close(); retry(n => n + 1); }
      } catch { /* Polling recovers from an unreadable event. */ }
    };
    stream.onerror = () => stream.close();
    return () => { window.clearInterval(timer); stream.close(); };
  }, [id, data?.status, data?.review_id]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    if (!/^[\w-]+$/.test(id)) {
      setError('Invalid report address.');
      return;
    }
    fetching.current = true;
    request<HealthReview>('/api/health-reviews/' + id, {
      cache: 'no-store',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then((review) => {
        if (controller.signal.aborted) return;
        if (
          review.review_id !== id ||
          typeof review.project !== 'string' ||
          ![review.areas, review.problems, review.limits, review.experts].every(
            Array.isArray,
          )
        )
          throw Error('Unknown report format.');
        setData(review);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      }).finally(() => { fetching.current = false; });
    return () => controller.abort();
  }, [id, attempt]);
  return (
    <div className="project-hub saved-report">
      <div className="report-toolbar">
        <a href="/">← Projects</a>
        {data && data.status !== 'running' && (
          <div>
            <button onClick={() => window.print()}>Print / Save PDF</button>
            <a
              className="download"
              href={'/api/health-reviews/' + id + '/report'}
              download
            >
              Download report
            </a>
          </div>
        )}
      </div>
      {error ? (
        <p role="alert">
          {error} <button onClick={() => retry((n) => n + 1)}>Retry</button>
        </p>
      ) : !data ? (
        <p role="status">Opening report…</p>
      ) : (
        <>
          <div className="saved-title">
            <div>
              <div className="proof-strip">
                <b>Source review</b>
                <b>{(data.verdict || data.status).replaceAll('_', ' ')}</b>
              </div>
              <h1>{data.project.split(/[\\/]/).pop()}</h1>
              <code>{data.project}</code>
            </div>
            <small>Saved {new Date(data.started_at).toLocaleString()}</small>
          </div>
          <p className={data.status === "running" ? "processing-status" : "result-status"} role="status" aria-live="polite" aria-atomic="true">{data.status === 'running' ? (progress || 'Review running. Results refresh automatically.') : data.summary}</p>
          {data.error && <p role="alert">{data.error}</p>}
          <div className="review-layout">
            <section>

              {data.status === 'finished' && data.problems.length > 0 && (
                <details className="local-tool">
                  <summary>Fix in local project</summary>
                  <p>This report reviewed a downloaded repository copy. Choose your local checkout to prepare fixes for the files you work on.</p>
                  <p>Mtool shows tested changes when available. Review and approve the exact plan before applying a change, then follow the fresh report.</p>
                  <ProjectSetup onFolder={async folder => {
                    const next = await examine(folder);
                    location.assign('?examination=' + encodeURIComponent(next));
                  }} />
                </details>
              )}
              <Findings problems={data.problems} />
              
              <details className="report-group" id="coverage"><summary>Coverage and limitations</summary>
              {data.status !== 'running' && data.areas.some(a => a.status === 'not_checked' && /only copied for reading|allow it to run/i.test(a.message)) && <RunRepositoryReview key={id} project={data.project} onStarted={next => location.assign('?review=' + encodeURIComponent(next))} />}
              {data.areas.map((area) => (
                <div key={area.area} className="step-row">
                  <b className={area.status}>
                    {area.status.replaceAll('_', ' ')}
                  </b>
                  <div>
                    <strong>{area.area}</strong>
                    <p>{area.message}</p>
                    {data.status !== 'running' && area.status === 'not_checked' && (area.area === 'types' || area.area === 'lint') && <ToolchainSetup key={id + area.area} id={id} area={area.area} />}
                  </div>
                </div>
              ))}
              {data.limits.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              </details>
              {!!data.experts.length && (
                <>
                  <details className="report-group"><summary>Review perspectives</summary>
                  <p>Automated checks grouped by role. Related findings link to their evidence. Questions still need human judgment.</p>
                  {data.experts.map((view) => (
                    <details key={view.role}>
                      <summary>
                        {view.role} · {view.status.replaceAll('_', ' ')}
                      </summary>
                      <p>{view.verdict}</p>
                      <ul>{data.problems.filter(problem => view.problem_ids?.includes(problem.id)).map(problem => (
                        <li key={problem.id}><a href={'#finding-' + problem.id}>{problem.title}</a></li>
                      ))}</ul>
                      {view.questions.map((q, i) => (
                        <p key={i}>{q}</p>
                      ))}
                    </details>
                  ))}
                  </details>
                </>
              )}
            </section>
            <aside>
              <h2>Findings</h2>
              <div className="severity-bar" aria-hidden="true">
                {(['problem', 'warning', 'note'] as const).map((key) => (
                  <i
                    key={key}
                    className={key}
                    style={{
                      flex: data.problems.filter((p) => p.severity === key)
                        .length,
                    }}
                  />
                ))}
              </div>
              {(['problem', 'warning', 'note'] as const).map((key) => {
                const matches = data.problems.filter((p) => p.severity === key);
                return (
                  <div key={key} className="count-line">
                    <span>
                      {key === 'problem'
                        ? 'Problems'
                        : key === 'warning'
                          ? 'Warnings'
                          : 'Notes'}
                    </span>
                    <b>{matches.length}</b>
                  </div>
                );
              })}
              <p>{data.status === 'running' ? 'Review in progress. Findings are incomplete.' : 'Saved snapshot. Files may have changed since this review.'}</p>
              <a href="#coverage">See what was checked ↓</a>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}









