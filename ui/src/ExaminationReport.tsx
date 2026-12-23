import { FileHelp, planFor } from './FileHelp';
import { useEffect, useState, useRef } from 'react';
import type { Examination, ExaminedProblem } from '../../contracts/examination';
import type { HealthProblem } from '../../contracts/health';
import { request } from './api';
import './report.css';

export const exams = '/api/examinations';
export async function examine(
  folder: string,
  allow_runs = false,
  fresh = false,
) {
  const result = await request<{ examination_id: string }>(exams, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder, allow_runs, fresh }),
  });
  if (!/^[\w-]+$/.test(result.examination_id) || !result.examination_id)
    throw Error('Missing examination ID.');
  return result.examination_id;
}

function Finding({
  item,
  first,
  all,
}: {
  item: HealthProblem;
  first: boolean;
  all: HealthProblem[];
}) {
  const p = item as Partial<ExaminedProblem>;
  const place = item.place;
  const content = (
    <>
      <div className="proof-strip">
        {p.state && (
          <b className={p.state}>
            {p.state === 'returned' ? 'Returned' : p.state}
          </b>
        )}
        {p.proof && (
          <b className={p.proof}>
            {p.proof === 'ran'
              ? 'Observed during execution'
              : 'Found in source'}
          </b>
        )}
        {p.first_seen && (
          <small>
            First seen {new Date(p.first_seen).toLocaleDateString()}
          </small>
        )}
      </div>
      {place && (
        <div className="reference">
          <code>
            {place.file}:{place.line}
          </code>{' '}
          · {place.certainty === 'exact' ? 'Exact location' : 'Likely location'}
        </div>
      )}
      <div className="reason-pair">
        <div>
          <h4>Why it matters</h4>
          <p>{item.why}</p>
        </div>
        <div>
          <h4>Suggested change</h4>
          <p>{item.fix}</p>
        </div>
      </div>
      {item.evidence?.length > 0 && (
        <details>
          <summary>Supporting evidence</summary>
          {item.evidence.map((line, i) => (
            <pre key={i}>{line}</pre>
          ))}
        </details>
      )}
      {item.more_places?.length > 0 && (
        <details>
          <summary>Other locations</summary>
          {item.more_places.map((loc, i) => (
            <p key={i}>
              {loc.file}:{loc.line}
            </p>
          ))}
        </details>
      )}
      {p.related?.map((id) => (
        <a key={id} href={'#finding-' + encodeURIComponent(id)}>
          {all.find((other) => other.id === id)?.title || id}
        </a>
      ))}
    </>
  );
  const title = (
    <>
      <span className={'severity ' + item.severity}>
        {item.severity} · {item.area}
      </span>
      <strong>{item.title}</strong>
    </>
  );
  return (
    <article
      id={'finding-' + item.id}
      className={first ? 'priority' : 'additional'}
    >
      {first ? (
        <>
          <h3>{title}</h3>
          {content}
        </>
      ) : (
        <details>
          <summary>{title}</summary>
          {content}
        </details>
      )}
    </article>
  );
}
export function Findings({ problems }: { problems: HealthProblem[] }) {
  return (
    <div className="findings">
      {problems.length > 0 && (
        <>
          <h2>Start here</h2>
          <Finding item={problems[0]} first all={problems} />
        </>
      )}
      {problems.length > 1 && <h2>Other findings</h2>}
      {problems.slice(1).map((item) => (
        <Finding key={item.id} item={item} first={false} all={problems} />
      ))}
    </div>
  );
}

export function ExaminationReport({
  id,
  open,
}: {
  id: string;
  open: (id: string) => void;
}) {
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
  const [guide, showGuide] = useState(false);
  const [pending, setPending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    setUpdates([]);
    setPolling(false);
    setFollow(true);
    showGuide(false);
    setFresh(false);
    setStopping(false);
    setIssue('');
  }, [id]);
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
          signal: controller.signal,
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
  return (
    <section className="analysis-report">
      <div className="report-lead">
        <div className="proof-strip">
          <b>{data.status}</b>
          <b>{data.runs ? 'Execution allowed' : 'Source review'}</b>
          {data.verdict && <b>{data.verdict.replaceAll('_', ' ')}</b>}
        </div>
        <h1>{data.project}</h1>
        <small>
          {data.folder} · {new Date(data.started_at).toLocaleString()}
        </small>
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
      {running && (
        <section className="live-steps" aria-label="Analysis progress">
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
              role="log"
              aria-label="Latest steps"
              ref={log}
              tabIndex={0}
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop + el.clientHeight < el.scrollHeight - 10)
                  setFollow(false);
              }}
            >
              {updates.map((row) => (
                <div key={row.key}>
                  <time dateTime={row.at}>
                    {new Date(row.at).toLocaleTimeString()}
                  </time>
                  <span>{row.step}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {!running && data.problems.length > 0 && (
        <div className="fix-guide">
          <button
            className="primary"
            aria-expanded={guide}
            aria-controls="fix-checklist"
            onClick={() => showGuide(!guide)}
          >
            Review fixes
          </button>
          <section
            id="fix-checklist"
            aria-label="Fix checklist"
            hidden={!guide}
          >
            <h2>Review fixes</h2>
            <code>{data.folder}</code>
            <p>
              Only tested plans can be applied here. For manual fixes, edit the
              examples and move downloaded files into this folder. Check for
              existing files first. Recheck the folder after saving to run a
              fresh source review.
            </p>
            <ol>
              {data.problems.map((item) => (
                <li key={id + item.id}>
                  <strong>{item.title}</strong>
                  {item.place && (
                    <code>
                      {item.place.file}:{item.place.line} ·{' '}
                      {item.place.certainty}
                    </code>
                  )}
                  <p>{item.why}</p>
                  {(() => {
                    const plan = planFor(item);
                    if (!plan || data.status !== 'finished')
                      return (
                        <>
                          <b>Manual fix</b>
                          <FileHelp project={data.project} item={item} />
                        </>
                      );
                    return (
                      <>
                        <pre dir="ltr">{plan.diff}</pre>
                        <p>
                          After applying this change, Mtool will retest the
                          project. {plan.retest}
                        </p>
                        <button
                          className="primary"
                          disabled={pending}
                          onClick={() =>
                            action(async () => {
                              const result = await request<{
                                examination_id: string;
                              }>(
                                exams +
                                  '/' +
                                  encodeURIComponent(id) +
                                  '/problems/' +
                                  item.id +
                                  '/apply',
                                {
                                  method: 'POST',
                                  headers: {
                                    'Content-Type': 'application/json',
                                  },
                                  body: JSON.stringify({
                                    plan_id: plan.plan_id,
                                  }),
                                },
                              );
                              if (
                                typeof result.examination_id !== 'string' ||
                                !/^[\w-]+$/.test(result.examination_id) ||
                                result.examination_id === id
                              )
                                throw Error(
                                  'No new test report received. Check the project before retrying.',
                                );
                              open(result.examination_id);
                            })
                          }
                        >
                          {pending ? 'Working…' : 'Approve and fix'}
                        </button>
                      </>
                    );
                  })()}
                </li>
              ))}
            </ol>
            <button
              disabled={pending}
              onClick={() =>
                action(async () =>
                  open(await examine(data.folder, false, true)),
                )
              }
            >
              Recheck folder
            </button>
            <p>
              To confirm runtime behavior, run the relevant tests separately.
            </p>
            <details>
              <summary>When can Mtool apply a fix?</summary>
              <p>
                For a configured project, open a failed{' '}
                <a href="?trace">local trace</a>, choose Find the cause, then
                Review change. Run the proposal in a temporary copy. If
                verification succeeds, review the plan before choosing Approve
                and fix.
              </p>
            </details>
          </section>
        </div>
      )}
      <div className="report-links">
        {!running && <a href="#findings">Findings</a>}
        <a href="#steps">Analysis steps</a>
        {data.risks.length > 0 && <a href="#risks">Risk files</a>}
        <a href="#limits">Coverage</a>
      </div>
      {alert}
      {data.error && <p role="alert">{data.error}</p>}
      <div className="report-controls">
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
              <button onClick={() => window.print()}>Print / Save PDF</button>
              <a
                download="project-report.json"
                href={
                  'data:application/json;charset=utf-8,' +
                  encodeURIComponent(JSON.stringify(data, null, 2))
                }
              >
                Export JSON
              </a>
            </div>
          </>
        )}
      </div>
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
            <Findings problems={data.problems} />
          ) : (
            <p>No findings recorded. Review coverage below.</p>
          )}
        </div>
      )}
      {!data.parts.length && !running && (
        <p>
          No application components identified. Runtime coverage may be limited.
        </p>
      )}
      {data.parts.length > 0 && (
        <>
          <h2>Project structure</h2>
          {data.parts.map((part, i) => (
            <p key={i}>
              <b>{part.name}</b> · {part.kind} · {part.what}{' '}
              <code>{part.folder}</code>
            </p>
          ))}
        </>
      )}
      <h2 id="steps">Analysis steps</h2>
      {data.saved_ms > 0 && (
        <p>Reusing previous results saved {data.saved_ms} ms.</p>
      )}
      {data.steps.map((step) => (
        <div key={step.id} className="step-row">
          <b className={step.status}>{step.status}</b>
          <div>
            <strong>{step.name}</strong>
            <p>{step.why}</p>
            {'reason' in step && typeof step.reason === 'string' && (
              <b>{step.reason.replaceAll('_', ' ')}</b>
            )}
            <div>{step.message}</div>
            <small>
              {step.tools.join(', ')} · {step.found} findings ·{' '}
              {step.duration_ms} ms
            </small>
          </div>
        </div>
      ))}
      {running && <Findings problems={data.problems} />}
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
            <p>{area.message}</p>
          </div>
        </div>
      ))}
      {data.limits.map((limit, i) => (
        <p key={i}>{limit}</p>
      ))}
    </section>
  );
}
