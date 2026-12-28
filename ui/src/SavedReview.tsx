import { DisclosureIcon } from './DisclosureIcon';
import { ReviewStream, useReview } from './ReviewStream';
import { ToolchainSetup } from './ToolchainSetup';
import { ProjectSetup } from './ProjectSetup';
import { examine } from './ExaminationReport';
import { RunRepositoryReview } from './RunRepositoryReview';
import { Findings } from './ReportDetails';

import {SourceList} from './SourceList';
export function SavedReview({ id }: { id: string }) {
  const review = useReview(id);
  const {data, error, retry} = review;
  return (
    <div className="project-hub saved-report">
      <div className="report-toolbar">
        <a href="?projects">← Projects</a>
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
      {error && !data ? (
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
          {review.active || review.events.length ? <ReviewStream id={id} review={review} /> :
            <p className="result-status" role="status">{data.summary}</p>}
          {data.error && <p role="alert">{data.error}</p>}
          <div className="review-layout">
            <section>

              {data.status === 'finished' && data.problems.length > 0 && (
                <details className="local-tool local-fix">
                  <summary>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                      <path d="M21 7a6 6 0 0 1-7.9 6.7L6 20.8a2 2 0 0 1-2.8-2.8l7.1-7.1A6 6 0 0 1 17 3l-4 4 4 4z"/>
                    </svg>
                    Fix in local project
                  </summary>
                  <p>This report reviewed a downloaded repository copy. Choose your local checkout to prepare fixes for the files you work on.</p>
                  <p>Mtool shows tested changes when available. Review and approve the exact plan before applying a change, then follow the fresh report.</p>
                  <ProjectSetup onFolder={async folder => {
                    const next = await examine(folder);
                    location.assign('?examination=' + encodeURIComponent(next));
                  }} />
                </details>
              )}
              {data.siteCheckId && <p><a href={'?site='+encodeURIComponent(data.siteCheckId)}>View pages and screenshots from this run</a></p>}
              <SourceList receipt={data.sourceReceipt} folder={data.project}/>
              <Findings problems={data.problems} folder={data.project} />
              
              <details className="report-group" id="coverage"><summary><DisclosureIcon name="list"/>Coverage and limitations</summary>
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
                  <details className="report-group"><summary><DisclosureIcon name="list"/>Review perspectives</summary>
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









