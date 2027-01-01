import { ReportFlow, ReportStatus } from './ReportStatus';
import { VerificationSummary } from './Verification';
import { DisclosureIcon } from './DisclosureIcon';
import { ReviewStream, useReview } from './ReviewStream';
import { ToolchainSetup } from './ToolchainSetup';
import { ProjectSetup } from './ProjectSetup';
import { examine } from './ExaminationReport';
import { RunRepositoryReview } from './RunRepositoryReview';
import { Findings } from './ReportDetails';

import {SourceCoverage,SourceList} from './SourceList';
import {useState} from 'react';
import {EvidenceReview,type LocalPlan} from './EvidenceReview';
export function SavedReview({ id }: { id: string }) {
  const [plan,setPlan]=useState<LocalPlan>();
  const review = useReview(id);
  const {data, error, retry} = review;
  const unsupported=data?.error?.startsWith('No source files were found');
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
              <ReportStatus data={data} outside={unsupported}/>
              <h1>{data.project.split(/[\\/]/).pop()}</h1>
              <code>{data.project}</code>
              {data.revision && /^[a-f0-9]{40}$/.test(data.revision) && <span> · Commit <code>{data.revision.slice(0,10)}</code></span>}
            </div>
            <small>Saved {new Date(data.started_at).toLocaleString()}</small>
          </div>
          {data.status!=='running' && <SourceCoverage receipt={data.sourceReceipt}/>}
          {!unsupported && <ReportFlow data={data}/>}
          {review.active || review.events.length ? <ReviewStream id={id} review={review} /> :
            <p className="result-status" role="status">{data.summary}</p>}
          {data.error && <p role="alert">{data.error.startsWith('No source files were found')
            ? 'No supported source files were found in this saved review. Start a fresh review to check current coverage.'
            : data.error}</p>}
          {data.status==='finished' && <VerificationSummary result={data.verification}/>}
          {data.status==='finished' && data.verification && <p>Source verification checks the primary location of each finding. Additional locations and runtime behavior need separate checks.</p>}
          {data.sourceReceipt && data.status==='finished' && <EvidenceReview revision={data.revision} onPlan={setPlan} key={id} id={id} receipt={data.sourceReceipt} problems={data.problems}/>}
          {!unsupported && <div className="review-layout">
            <section>

              {data.status === 'finished' && data.problems.length > 0 && (
                <details id="checkout-repair" className="local-tool local-fix">
                  <summary>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                      <path d="M21 7a6 6 0 0 1-7.9 6.7L6 20.8a2 2 0 0 1-2.8-2.8l7.1-7.1A6 6 0 0 1 17 3l-4 4 4 4z"/>
                    </svg>
                    Fix in local project
                  </summary>
                  <p>This report reviewed a downloaded repository copy. Choose your local checkout to prepare fixes for the files you work on.</p>
                  <p>Mtool shows tested changes when available. Review and approve the exact plan before applying a change, then follow the fresh report.</p>
                  <ProjectSetup onFolder={async folder => {
                    const next = await examine(folder, false, true);
                    location.assign('?examination=' + encodeURIComponent(next) + '#fix-checklist');
                  }} />
                </details>
              )}
              {data.siteCheckId && <p><a href={'?site='+encodeURIComponent(data.siteCheckId)}>View pages and screenshots from this run</a></p>}
              <SourceList revision={data.revision} receipt={data.sourceReceipt} folder={data.project}/>
              <div id="findings"><Findings revision={data.revision} key={id} problems={data.problems} folder={data.project} review={data.status==='finished' ? problem => {
                if(!data.revision && plan?.id===id && plan.matched.includes(problem))return location.assign(plan.href);
                const panel=document.getElementById('checkout-repair') as HTMLDetailsElement;
                panel.open=true;
                panel.querySelector<HTMLInputElement>('input[placeholder="Paste a folder path"]')?.focus();
                panel.scrollIntoView?.({block:'start'});
              } : undefined} /></div>
              <details className="report-group" id="coverage"><summary><DisclosureIcon name="list"/>Coverage and limitations</summary>
              {data.status !== 'running' && data.areas.some(a => a.status === 'not_checked' && /only copied for reading|allow it to run/i.test(a.message)) && <RunRepositoryReview key={id} project={data.project} onStarted={next => location.assign('?review=' + encodeURIComponent(next))} />}
              {data.areas.map((area) => (
                <div key={area.area} className="step-row">
                  <b className={area.status}>
                    {area.status.replaceAll('_', ' ')}
                  </b>
                  <div>
                    <strong>{area.area}</strong>
                    <p>{area.message==='The project does not use ESLint' ? 'ESLint did not run. This older report does not distinguish a missing config from an unavailable executable. Check the lint script in package.json.' : area.message}</p>
                    {area.area==='security' && <p>Limited source checks only. This result does not establish that sign-in, permissions, sessions or deployed settings are secure. Review package advisories separately.</p>}
                    {area.status==='not_checked' && area.area==='types' && <p>This describes the reviewed copy. A JavaScript project may intentionally omit TypeScript. Check its package.json and tsconfig.json before adding a compiler.</p>}
                    {area.status==='not_checked' && area.area==='lint' && <p>Lint checks code against project rules. Check package.json for an existing lint script before adding ESLint.</p>}
                    {data.status !== 'running' && area.status === 'not_checked' && !/npm run lint references/.test(area.message) && (area.area === 'types' || area.area === 'lint') && <ToolchainSetup key={id + area.area} id={id} area={area.area} />}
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
          </div>}
        </>
      )}
    </div>
  );
}









