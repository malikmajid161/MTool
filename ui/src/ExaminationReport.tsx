import { ReportStatus } from './ReportStatus';
import { VerificationSummary } from './Verification';
import {SourceCoverage,SourceList,StepInfo} from './SourceList';
import {EvidenceReview} from './EvidenceReview';
import {rememberRun} from './RunReturn';
import { DisclosureIcon } from './DisclosureIcon';
import { SecuritySummary } from './SecuritySummary';
import { HistoryScan, TraceCheck } from './GitHistory';
import { Companion } from './Companion';
import { ProjectSetup, broadFolder } from './ProjectSetup';
import { ChangeReceipt } from './ChangeReceipt';
import { FolderFixes } from './FolderFixes';
import { FixIt } from './FixIt';
import { useEffect, useState, useRef } from 'react';
import type { Examination } from '../../contracts/examination';
import { Findings, ReportExport, CoverageNotes } from './ReportDetails';
import { request } from './api';
import './report.css';

function ReportIdentity({data}:{data:Examination}) {
  const [copied,setCopied]=useState('');
  const title = /(?:^|[\\/])temp[\\/]|^\/tmp\//i.test(data.folder)
    ? data.project.replace(/-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i,'')
    : data.project;
  return <>
    <h1>{title || data.project}</h1>
    <div className="report-meta">
      <span>Report ID</span><code>{data.examination_id}</code>
      <button type="button" onClick={async()=>{
        try {await navigator.clipboard.writeText(data.examination_id);setCopied('Copied')}
        catch {setCopied('Select the ID to copy')}
      }}>{copied || 'Copy ID'}</button>
      <time dateTime={data.started_at}>{new Date(data.started_at).toLocaleString()}</time>
    </div>
    <details className="report-path"><summary><DisclosureIcon name="folder"/>Project details</summary>
      <p>Project <code>{data.project}</code></p>
      <p>Folder <code>{data.folder}</code></p>
    </details>
  </>;
}

export const exams = '/api/examinations';
export async function examine(
  folder: string,
  allow_runs = false,
  fresh = false,
  ai = false,
) {
  const result = await request<{ examination_id: string }>(exams, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      folder,
      allow_runs,
      fresh,
      ...(ai && { ai: true }),
    }),
  });
  if (!/^[\w-]+$/.test(result.examination_id) || !result.examination_id)
    throw Error('Missing examination ID.');
  rememberRun('examination',result.examination_id);
  return result.examination_id;
}

export function ExaminationReport({
  receipt,
  id,
  open,
}: {
  id: string;
  receipt?: string;
  open: (id: string, message?: string) => void;
}) {
  const [repairTarget,showRepair]=useState<{report:string;problem:string}>();
  const [data, setData] = useState<Examination>();
  const [issue, setIssue] = useState('');
  const [retry, setRetry] = useState(0);
  const [updates, setUpdates] = useState<
    { at: string; step: string; key: number }[]
  >([]);
  const [polling, setPolling] = useState(false);
  const [follow, setFollow] = useState(true);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = log.current;
    if (panel && follow) panel.scrollTop = panel.scrollHeight;
  }, [updates, follow]);
  const [choosing, choose] = useState(false);
  const [target, setTarget] = useState('');
  const [pending, setPending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    choose(false);
    setTarget('');
    setUpdates([]);
    setPolling(false);
    setFollow(true);
    setFresh(false);
    setStopping(false);
    setIssue('');
  }, [id]);
  useEffect(() => {
    if (
      !target ||
      !data ||
      data.examination_id !== id ||
      data.status === 'running'
    )
      return;
    setTarget('');
    void action(async () => open(await examine(target)));
  }, [target, data, id]);
  const path = exams + '/' + encodeURIComponent(id);
  useEffect(() => {
    const controller = new AbortController();
    let stream: EventSource | undefined,
      timer: number,
      sequence = 0;
    async function load() {
      if (!/^[\w-]+$/.test(id)) {
        setIssue('Invalid examination address.');
        return;
      }
      const ticket = ++sequence;
      window.clearTimeout(timer);
      try {
        const next = await request<Examination>(path, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (controller.signal.aborted || ticket !== sequence) return;
        if (
          next.examination_id !== id ||
          ![
            next.parts,
            next.steps,
            next.areas,
            next.problems,
            next.risks,
            next.fixed,
            next.limits,
          ].every(Array.isArray)
        )
          throw Error('Invalid project report.');
        setData(next);
        setIssue('');
        if (next.status !== 'running') {
          stream?.close();
          return;
        }
        rememberRun('examination',id);
        if (!stream && typeof EventSource !== 'undefined') {
          stream = new EventSource(path + '/events');
          let key = 0;
          stream.onmessage = (event) => {
            if (controller.signal.aborted) return;
            try {
              const item = JSON.parse(event.data);
              if (
                item?.type === 'progress' &&
                typeof item.step === 'string' &&
                typeof item.at === 'string' &&
                Number.isFinite(Date.parse(item.at))
              ) {
                const next = { at: item.at, step: item.step, key: ++key };
                setUpdates((old) => [...old.slice(-99), next]);
              }
            } catch {
              /* The report request below remains authoritative. */
            }
            void load();
          };
          stream.onerror = () => {
            stream?.close();
            if (!controller.signal.aborted) setPolling(true);
          };
        }
        timer = window.setTimeout(load, 2500);
      } catch (e) {
        if (!controller.signal.aborted && ticket === sequence)
          setIssue(String(e));
      }
    }
    void load();
    return () => {
      controller.abort();
      stream?.close();
      window.clearTimeout(timer);
    };
  }, [id, path, retry]);
  async function action(work: () => Promise<void>) {
    setPending(true);
    setIssue('');
    try {
      await work();
    } catch (e) {
      setIssue(String(e));
    } finally {
      setPending(false);
    }
  }
  const alert = issue && (
    <div role="alert">
      {issue}{' '}
      <button onClick={() => setRetry((n) => n + 1)}>Reload report</button>
    </div>
  );
  if (!data || data.examination_id !== id)
    return alert || <p role="status">Opening project report…</p>;
  const running = data.status === 'running';
  // The copy of this report was removed, so there is nothing left to change.
  const removed = !!data.repair_result?.undone && data.repair_result.folder !== data.repair_result.original;
  // A review that found no application parts says so before its summary. Otherwise the scope stands after the findings.
  const scope = (!running || data.survey) && (
          <section className="review-scope" aria-label="Review scope">
            <strong>{data.runs ? 'Check execution details' : 'Source only · App and tests were not run'}</strong>
            {data.sourceReceipt?.unity && <p>Unity project · Generated cache excluded. Gameplay requires separate Unity tests.</p>}
            {!running && !data.parts.length && !data.sourceReceipt?.unity && (
              <p>No application components identified. A packaged build can hide the original code. Choose the source folder instead. For Unity, look for Assets, Packages and ProjectSettings together.</p>
            )}
            {data.parts.some(part => /(^|[\\/])Library[\\/]PackageCache[\\/]/i.test(part.folder)) && (
              <p>This review includes the Unity package cache. Package warnings can come from dependencies. Choose the Assets subfolder to focus on game scripts. This does not verify gameplay.</p>
            )}
            {data.survey?.totals && (
              <div>
                <b>Inventory · {data.survey.totals.files} files</b>
                <p>In Git projects the inventory can omit untracked files. Individual checks may cover fewer files.</p>
                {data.survey.languages?.map(lang => <span key={lang.name}>{lang.name} · {lang.files}</span>)}
              </div>
            )}
            <a href="#steps" onClick={() => document.querySelector<HTMLDetailsElement>('#steps')?.setAttribute('open','')}>See checks and skipped steps</a>
            {!running && !data.parts.length && <a href="?projects">Choose source folder</a>}
          </section>
        );
  return (
    <section className="analysis-report">
      <div className="report-lead">
        <ReportStatus data={data}/>
        <ReportIdentity key={'identity-'+data.examination_id} data={data}/>
        {data.last_repair && <ChangeReceipt data={data} result={data.last_repair}/>}
        {data.repair_result && <ChangeReceipt data={data} result={data.repair_result}/>}
        {receipt && !data.repair_result && (
          <p role="status">
            <strong>{receipt}</strong>
          </p>
        )}

        {!removed && !data.last_repair && !running && data.problems.length > 0 && (
          <FolderFixes
            key={'fix-'+id}
            target={repairTarget}
            data={data}
            pending={pending}
            action={action}
            open={open}
            prepare={async () =>
              open(await examine(data.folder, true, true, true))
            }
            checkCopy={async folder=>open(await examine(folder,false,true))}
            recheck={async () => open(await examine(data.folder, false, true))}
          />
        )}
        {alert}
        {!running && <SourceCoverage receipt={data.sourceReceipt}/>}
        {!data.parts.length && scope}
        <p role="status">{data.summary}</p>
        <div className="report-numbers">
          {[
            [
              data.problems.filter((p) => p.severity === 'problem').length,
              'Problems',
            ],
            [data.steps.length, 'Steps'],
            [
              data.problems.filter((p) => p.severity === 'warning').length,
              'Warnings',
            ],
            [
              data.problems.filter((p) => p.severity === 'note').length,
              'Notes',
            ],
          ].map(([value, label]) => (
            <div key={label}>
              <strong>{value}</strong>
              {label}
            </div>
          ))}
        </div>
      </div>
      <div className="report-columns">
      <div className="report-main">
      {(running ||
        broadFolder(data.folder) ||
        choosing ||
        data.parts.length > 1) && (
        <div className="scope-warning">
          {broadFolder(data.folder) && (
            <>
              <strong>This review covers the whole folder</strong>
              <p>
                Findings may belong to different projects. Choose one project
                for a separate report.
              </p>
            </>
          )}
          <button aria-expanded={choosing} onClick={() => choose(!choosing)}>
            {choosing ? 'Close folder picker' : 'Choose a subfolder'}
          </button>
          {choosing && (
            <div className="hub-content">
              {running && (
                <p>
                  Browse without interrupting this review. Selecting Analyze
                  will stop it after the current step and start a source review
                  of your selection.
                </p>
              )}
              {target ? (
                <p role="status">
                  Waiting for the current step to finish before reviewing{' '}
                  {target}{' '}
                  <button onClick={() => setTarget('')}>
                    Cancel next review
                  </button>
                </p>
              ) : (
                <ProjectSetup
                  initialFolder={data.folder}
                  onFolder={async (folder) => {
                    if (!running) return open(await examine(folder));
                    if (!stopping) {
                      await request(path + '/stop', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: '{}',
                      });
                      setStopping(true);
                      setRetry((n) => n + 1);
                    }
                    setTarget(folder);
                  }}
                />
              )}
            </div>
          )}
        </div>
      )}
      {running && (
        <section className="live-steps processing-panel" aria-label="Analysis progress">
          <div className="live-heading">
            <strong>
              {polling ? 'Checking for updates' : 'Analysis in progress'}
            </strong>
            {updates.length > 0 && (
              <button
                aria-pressed={follow}
                onClick={() => setFollow((f) => !f)}
              >
                {follow ? 'Pause scrolling' : 'Follow latest'}
              </button>
            )}
          </div>
          {updates.length > 0 && (
            <div
              role="log" data-following={!polling}
              aria-label="Latest steps"
              ref={log}
              tabIndex={0}
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop + el.clientHeight < el.scrollHeight - 10)
                  setFollow(false);
              }}
            >
              {updates.map((row,i) => (
                <div key={row.key}>
                  <time dateTime={row.at}>
                    {new Date(row.at).toLocaleTimeString()}
                  </time>
                  <StepInfo step={row.step} at={row.at} next={updates[i+1]?.at} project={data.folder}/>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="report-links">
        {!running && <a href="#findings">Findings</a>}
        {(!running || data.survey) && <a href="#companion">Companion</a>}
        <a href="#steps" onClick={()=>document.getElementById('steps')?.setAttribute('open','')}>Analysis steps</a>
        {data.risks.length > 0 && <a href="#risks">Risk files</a>}
        <a href="#limits">Coverage</a>
        {!running && <a href="#run-again">Run again</a>}
      </div>
      {data.error && <p role="alert">{data.error}</p>}
      {data.fixed.length > 0 && (
        <div className="resolved">
          <h2>No longer found on recheck</h2>
          {data.fixed.map((f, i) => (
            <p key={i}>
              {f.title} · {f.file} · {new Date(f.fixed_at).toLocaleDateString()}
            </p>
          ))}
        </div>
      )}
      {!running && (
        <div id="findings">
          {data.problems.length ? (
            <Findings examination={data.runs && data.status==='finished'?id:undefined} steps={data.steps} problems={data.problems} folder={data.folder}
              fix={!removed && !data.last_repair && data.status==='finished' ? {disabled:pending, recheck:()=>void action(async()=>open(await examine(data.folder,false,true))),
                use:item=><FixIt id={id} folder={data.folder} item={item} disabled={pending} open={open}
                  checkCopy={folder=>void action(async()=>open(await examine(folder,false,true)))}
                  recheck={()=>void action(async()=>open(await examine(data.folder,false,true)))}/>} : undefined}
              review={!removed && !data.last_repair && data.status==='finished' ? problem=>showRepair({report:id,problem}) : undefined} />
          ) : (
            <p>No findings recorded. Review coverage below.</p>
          )}
        </div>
      )}
      {!running && <SecuritySummary problems={data.problems} />}
        <SourceList receipt={data.sourceReceipt} folder={data.folder}/>
        {data.status==='finished' && data.sourceReceipt && <EvidenceReview key={'files-'+id} id={id} receipt={data.sourceReceipt} problems={data.problems}/>}
      {data.parts.length > 0 && (
        <>
          <details className="report-group"><summary><DisclosureIcon name="folder"/>Project structure</summary>
          {data.parts.map((part, i) => (
            <p key={i}>
              <b>{part.name}</b> · {part.kind} · {part.what}{' '}
              <code>{part.folder}</code>
            </p>
          ))}
          </details>
        </>
      )}
      {(!running || data.survey) && (
        <details className="report-group"><summary><DisclosureIcon name="folder"/>Explore project files</summary><Companion
          key={'companion-' + id}
          folder={data.folder}
          survey={data.survey}
        /></details>
      )}
      {!running && <HistoryScan key={'history-' + id} folder={data.folder} />}
      <details className="report-group" id="steps" open={running}><summary><DisclosureIcon name="branch"/>Analysis steps</summary>
      {data.saved_ms > 0 && (
        <p>Reusing previous results saved {data.saved_ms} ms.</p>
      )}
      {data.steps.map((step) => (
        <div key={step.id} className="step-row" data-step={step.status}>
          {step.status==='done' && <svg className="step-check" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5 10l3 3 7-7" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round"/>
          </svg>}
          <b className={step.status}>{step.status}</b>
          <div>
            <strong className="stream-event"><DisclosureIcon name={step.id==='tests'?'terminal':step.id==='browser'?'watch':'list'}/>{step.name}</strong>
            <p>{step.why}</p>
            {'reason' in step && typeof step.reason === 'string' && (
              <b>{step.reason.replaceAll('_', ' ')}</b>
            )}
            <div>{step.message}</div>
            <small>
              {step.status==='done' && step.checked?.files!=null && <span>{step.checked.files} source files checked · </span>}
              {step.tools.join(', ')} · {step.found} findings ·{' '}
              {step.duration_ms} ms
            </small>
            {!running && step.status === 'done' && step.found > 0 &&
              (step.id.startsWith('check:') || step.id === 'tests') && (
                <TraceCheck key={id} folder={data.folder} />
              )}
          </div>
        </div>
      ))}
      </details>
      {running && <Findings steps={data.steps} problems={data.problems} folder={data.folder} />}
      {data.risks.length > 0 && (
        <>
          <h2 id="risks">Files to investigate</h2>
          {data.risks.map((r) => (
            <div key={r.file}>
              <strong>{r.file}</strong>
              <p>{r.reason}</p>
              <small>
                {r.problems} findings · {r.areas.join(', ')} ·{' '}
                {r.tested ? 'Tested' : 'No test identified'}
                {r.changes !== null && ' · ' + r.changes + ' changes'}
              </small>
            </div>
          ))}
        </>
      )}
      <h2 id="limits">Coverage and limits</h2>
      {data.areas.map((area) => (
        <div key={area.area} className="step-row">
          <b className={area.status}>{area.status.replaceAll('_', ' ')}</b>
          <div>
            <strong>{area.area}</strong>
            <p>{area.message==='The project does not use ESLint' ? 'ESLint did not run. This older report does not distinguish a missing config from an unavailable executable. Check the lint script in package.json.' : area.message}</p>
                    {area.area==='security' && <p>Limited source checks only. This result does not establish that sign-in, permissions, sessions or deployed settings are secure. Review package advisories separately.</p>}
                    {area.status==='not_checked' && area.area==='types' && <p>This describes the reviewed copy. A JavaScript project may intentionally omit TypeScript. Check its package.json and tsconfig.json before adding a compiler.</p>}
                    {area.status==='not_checked' && area.area==='lint' && <p>Lint checks code against project rules. Check package.json for an existing lint script before adding ESLint.</p>}
          </div>
        </div>
      ))}
      <CoverageNotes limits={data.limits} />
      </div>
      <aside className="report-side" aria-label="About this check">
      <div className="report-controls" id="run-again">
        {running ? (
          <button
            disabled={pending || stopping}
            onClick={() =>
              action(async () => {
                await request(path + '/stop', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: '{}',
                });
                setStopping(true);
                setRetry((n) => n + 1);
              })
            }
          >
            {stopping ? 'Stopping after this step…' : 'Stop after current step'}
          </button>
        ) : (
          <>
            <p>
              {!data.runs && (
                <b>Source only. The application and tests did not run. </b>
              )}
              Only run trusted code. Mtool uses a copy without .env files, keys
              or databases.
            </p>
            <label>
              <input
                type="checkbox"
                checked={fresh}
                onChange={(e) => setFresh(e.target.checked)}
              />{' '}
              Ignore saved results
            </label>
            <div>
              <button
                disabled={pending}
                className="primary"
                onClick={() =>
                  action(async () =>
                    open(await examine(data.folder, true, fresh)),
                  )
                }
              >
                Run the project's tests and page as well
              </button>
              <button
                disabled={pending}
                onClick={() =>
                  action(async () =>
                    open(await examine(data.folder, false, fresh)),
                  )
                }
              >
                Review source again
              </button>
              <ReportExport data={data} />
            </div>
          </>
        )}
      </div>
        {data.status==='finished' && <VerificationSummary result={data.verification}/>}
        {data.siteCheckIds?.map((id,i)=><p key={id}><a href={'?site='+encodeURIComponent(id)}>Browser check {i+1} · View pages and screenshots from this run</a></p>)}
        {data.parts.length > 0 && scope}
      </aside>
      </div>
    </section>
  );
}


