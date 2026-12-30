import { HistoryControls, useHiddenHistory } from './HistoryControls';
import { DisclosureIcon } from './DisclosureIcon';
import { rememberRun } from './RunReturn';
import { running } from './investigationRunning';
import { lazy, Suspense } from 'react';
const InvestigationDesk = lazy(()=>import('./InvestigationDesk').then(m=>({default:m.InvestigationDesk})));
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  Investigation,
  InvestigationListItem,
  InvestigationEvent,
  Proposal,
} from '../../contracts/investigation';
import { ApiFailure, post, request } from './api';
import { Header } from './Header';
import { FixReview, Source, type Act } from './FixReview';
import { Lab } from './Lab';
import './investigation.css';

const root = '/api/investigations';
const safe = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);
const meanings = {
  observed: 'The failure is confirmed',
  localized: 'The trigger is known. The cause is not proven',
  verified: 'Changing this code removed the failure, and restoring it brought the failure back',
  inconclusive: 'The evidence does not decide',
};

export function FindTrigger({ id }: { id: string }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [caseId, setCaseId] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let closed = false;
    hasBundledShop().then(demo=>demo?[]:request<InvestigationListItem[]>(root))
      .then((items) => {
        if (closed) return;
        if (!Array.isArray(items)) throw Error('Invalid investigation history.');
        const saved = items.find((item) => item.check_id === id && safe(item.investigation_id));
        if (saved) setCaseId(saved.investigation_id);
      })
      .catch(() => {
        if (!closed) setError('Could not load previous investigations.');
      })
      .finally(() => {
        if (!closed) setLoading(false);
      });
    return () => {
      closed = true;
    };
  }, [id]);
  if (caseId) return <InvestigationView key={caseId} id={caseId} traceId={id} />;
  if (loading) return <p role="status">Looking for saved investigations…</p>;
  async function start() {
    setPending(true);
    setError('');
    try {
      const data = await post<{ investigation_id: string }>(root, { check_id: id });
      if (!safe(data.investigation_id)) throw Error('Invalid investigation response.');
      rememberRun('investigation',data.investigation_id);
      setCaseId(data.investigation_id);
    } catch (e) {
      setError((e as Error).message);
      setPending(false);
    }
  }
  return (
    <div className="investigate-link">
      <span>Test which input triggers the failure, then review the evidence and propose a fix.</span>
      <button disabled={pending} onClick={start}>
        {pending ? 'Starting…' : 'Find the cause'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function Frame({ children, inline }: { children: ReactNode; inline?: boolean }) {
  if (inline) return <div className="lab inline-investigation">{children}</div>;
  return (
    <div className="workbench desk lab">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main">{children}</main>
    </div>
  );
}
import {hasBundledShop} from './bundled';
export function InvestigationList() {
  const hidden = useHiddenHistory();
  const [items, setItems] = useState<InvestigationListItem[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    hasBundledShop().then(demo=>demo?[]:request<InvestigationListItem[]>(root))
      .then((data) => {
        if (
          !Array.isArray(data) ||
          !data.every(
            (i) => safe(i.investigation_id) && typeof i.summary === 'string' && typeof i.build === 'string',
          )
        )
          throw Error('Invalid investigation list.');
        setItems(data);
      })
      .catch((e) => setError(e.message));
  }, []);
  return (
    <Frame>
      <div className="lab-intro">
        <div>
          <div className="kicker">Workspace</div>
          <h1>Investigations</h1>
        </div>
        <div className="source-bar"><a href="?activity">View history</a><a href="?projects">New check →</a></div>
      </div>
      <Suspense fallback={<p role="status">Opening findings…</p>}><InvestigationDesk/></Suspense>
      <div className="lab-intro"><h2>Local traces</h2><a href="?trace">View local checks →</a></div>
      {items && <HistoryControls ids={items.filter(i=>i.status!=='running').map(i=>'?investigation='+i.investigation_id)} label="investigation"/>}
      {error ? (
        <p role="alert">
          {error} <a href="?investigation">Retry</a>
        </p>
      ) : !items ? (
        <p>Loading…</p>
      ) : !items.some(i=>!hidden.has('?investigation='+i.investigation_id)) ? (
        <p className="source-note">To test what triggers a failure, open a failed local check and choose “Find the cause”. Saved investigations appear here.</p>
      ) : (
        items.filter(i=>!hidden.has('?investigation='+i.investigation_id)).map((i) => (
          <a className="pane case-row" href={'?investigation=' + i.investigation_id} key={i.investigation_id}>
            <strong>
              {i.build} · {i.finding}
            </strong>
            <time>{new Date(i.started_at).toLocaleString()}</time>
            <p>{i.summary}</p>
          </a>
        ))
      )}
    </Frame>
  );
}
function Findings({ data: d }: { data: Investigation }) {
  return (
    <section className="pane findings" aria-label="Investigation findings">
      <h2>Investigation findings</h2>
      <div className="finding-grid">
        <div>
          <h3>Source location</h3>
          {!d.code.length && <p>No source location recorded.</p>}
          {d.code.map((c) => (
            <div key={c.id}>
              <a href={view(c.id)}>
                {c.file}:{c.start_line}
                {c.end_line !== c.start_line && '–' + c.end_line}
              </a>
              <p>
                {c.match === 'statement'
                  ? 'Recorded SQL matches this statement.'
                  : 'Name match only. Inspect this reference before proposing a change.'}
              </p>
            </div>
          ))}
        </div>
        <div>
          <h3>Database writes</h3>
          {!d.writes.length && <p>No database write recorded.</p>}
          {d.writes.map((w) => (
            <div key={w.id}>
              <a href={view(w.id)}>
                {w.operation} {w.table}
              </a>
              {w.wrote_wrong_value && <p className="wrong">This write stored the wrong value.</p>}
              <div className="column-names">
                {w.changes.map((c) => (
                  <code key={c.field}>
                    {w.table}.{c.field}
                  </code>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {d.proposals.length > 0 && (
        <>
          <h3>Proposed fixes</h3>
          {d.proposals.map((p) => (
            <div className="fix-row" key={p.id}>
              <a href={view(p.id)}>
                {p.id} · {p.status}
              </a>
              <div>
                {p.explanation}
                <p>
                  {p.applied?.message ?? p.verification?.conclusion ?? 'No verification result recorded.'}
                </p>
              </div>
            </div>
          ))}
        </>
      )}
      <details className="review-scope">
        <summary><DisclosureIcon name="list"/>Review scope and next checks</summary>
        <h3>Reproduce the failure</h3>
        <p>{d.trigger?.statement ?? 'No trigger isolated. Inspect the experiments and their inputs.'}</p>
        <h3>Data integrity</h3>
        <p>
          {d.rule_statement} Check the expected values against the project requirements before relying on this
          rule.
        </p>
        <h3>Release evidence</h3>
        <p>
          The failing cases should break the rule before the change and after restoration. Controls should
          hold throughout.
        </p>
        {d.proposals.map((p) => (
          <div key={p.id}>
            <b>
              {p.id} · {p.file}
            </b>
            {p.verification && (
              <div className="matrix" role="region" aria-label={'Test outcomes for ' + p.id} tabIndex={0}>
                <table>
                  <thead>
                    <tr>
                      <th>Phase</th>
                      <th>Case</th>
                      <th>Role</th>
                      <th>Rule outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.verification.phases.flatMap((phase) =>
                      phase.cases.map((item, index) => (
                        <tr key={phase.phase + index}>
                          <th scope="row">{phase.phase}</th>
                          <td>{item.label}</td>
                          <td>{item.role}</td>
                          <td>{item.outcome.replaceAll('_', ' ')}</td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {p.plan?.not_tested.map((text, i) => (
              <p key={i}>Outside the test scope · {text}</p>
            ))}
            <p>{p.applied?.message ?? 'No result from applying this change to the project.'}</p>
          </div>
        ))}
        {!d.proposals.length && (
          <p>Test a proposed change in a temporary copy before considering approval.</p>
        )}
        <p>
          These checks cover the recorded cases. Production traffic, security, accessibility and broader
          regressions require separate tests.
        </p>
      </details>
    </section>
  );
}

function valid(data: Investigation, id: string) {
  return (
    data?.schema_version === 1 &&
    data.investigation_id === id &&
    safe(data.check_id) &&
    Object.hasOwn(meanings, data.finding) &&
    typeof data.summary === 'string' &&
    Array.isArray(data.limits) &&
    data.limits.every((s) => typeof s === 'string') &&
    [data.suspects, data.experiments, data.writes, data.code, data.proposals].every(
      (list) => Array.isArray(list) && list.every((row) => safe(row.id)),
    ) &&
    data.code.every(
      (c) =>
        typeof c.file === 'string' &&
        Number.isInteger(c.start_line) &&
        c.start_line > 0 &&
        Number.isInteger(c.end_line) &&
        c.end_line >= c.start_line &&
        Array.isArray(c.lines) &&
        c.lines.every((line) => typeof line === 'string'),
    ) &&
    data.writes.every(
      (w) =>
        typeof w.table === 'string' &&
        Array.isArray(w.changes) &&
        w.changes.every((c) => typeof c.field === 'string'),
    ) &&
    data.proposals.every(
      (p) =>
        typeof p.diff === 'string' &&
        typeof p.file === 'string' &&
        (!p.plan ||
          (typeof p.plan.plan_id === 'string' &&
            [p.plan.steps, p.plan.tested, p.plan.not_tested].every(
              (arr) => Array.isArray(arr) && arr.every((x) => typeof x === 'string'),
            ))),
    )
  );
}
const selected = () => new URLSearchParams(location.hash.slice(1)).get('view') || '';
export const view = (v: string) => '#view=' + encodeURIComponent(v);

export function InvestigationView({ id, traceId }: { id: string; traceId?: string }) {
  const base = root + '/' + encodeURIComponent(id);
  const [data, setData] = useState<Investigation>();
  const [tab, select] = useState(selected);
  const [events, add] = useState<string[]>([]);
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState('');
  const [disabled, setDisabled] = useState<Set<string>>(new Set());
  const lock = useRef(false);
  const version = useRef(0);
  const read = useCallback(async () => {
    const token = ++version.current;
    if (!safe(id)) throw Error('Invalid investigation address.');
    const next = await request<Investigation>(base);
    if (!valid(next, id) || (traceId && next.check_id !== traceId))
      throw Error('Could not read the investigation.');
    if (token === version.current) setData(next);
    return next;
  }, [id, base, traceId]);
  useEffect(() => {
    const change = () => select(selected());
    window.addEventListener('hashchange', change);
    read().catch((e) => setIssue(e.message));
    return () => {
      version.current++;
      window.removeEventListener('hashchange', change);
    };
  }, [read]);
  const active = !!data && running(data);
  useEffect(() => {
    if (active && data?.investigation_id === id) rememberRun('investigation', id);
  }, [active, data?.investigation_id, id]);
  useEffect(() => {
    if (!active && !busy) return;
    let closed = false;
    const stream = new EventSource(base + '/events');
    async function refresh() {
      try {
        const next = await read();
        if (!closed && !running(next)) {
          setBusy(false);
          lock.current = false;
        }
      } catch (e) {
        if (!closed) setIssue((e as Error).message);
      }
    }
    stream.onmessage = (event) => {
      try {
        const info: InvestigationEvent = JSON.parse(event.data);
        if (typeof info.step === 'string' && info.type === 'progress') add((old) => [...old, info.step]);
        if (info.type === 'done') stream.close();
        void refresh();
      } catch {
        stream.close();
      }
    };
    stream.onerror = () => stream.close();
    const timer = setInterval(refresh, 3000);
    return () => {
      closed = true;
      stream.close();
      clearInterval(timer);
    };
  }, [active, busy, base, read]);
  const act: Act = async (suffix, body = {}) => {
    if (lock.current || active) return;
    lock.current = true;
    setIssue('');
    add([]);
    const approval = suffix.endsWith('/apply');
    if (approval) setDisabled((old) => new Set(old).add(suffix));
    try {
      const result = await post<Proposal>(base + suffix, body);
      if (suffix === '/proposals' || suffix.endsWith('/undo')) {
        await read();
        if (suffix === '/proposals' && safe(result.id)) location.hash = view(result.id);
        lock.current = false;
      } else {
        setStale('');
        if (suffix.endsWith('/run'))
          setDisabled((old) => {
            const next = new Set(old);
            next.delete(suffix.slice(0, -3) + 'apply');
            return next;
          });
        setBusy(true);
      }
    } catch (e) {
      lock.current = false;
      if (e instanceof ApiFailure && e.code === 'file_changed') setStale(suffix);
      setIssue((e as Error).message);
    }
  };
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab) focus.current?.focus();
  }, [tab]);
  if (!data)
    return (
      <Frame inline={!!traceId}>
        {issue ? (
          <p role="alert">
            {issue} <a href={location.href}>Retry</a>
          </p>
        ) : (
          <p role="status">Loading investigation…</p>
        )}
      </Frame>
    );
  const d = data;
  const current = tab || d.proposals.at(-1)?.id || 'experiments';
  const proposal = d.proposals.find((p) => p.id === current);
  const code = d.code.find((c) => c.id === current);
  const waiting = active || busy;
  const latest = d.proposals.at(-1);
  return (
    <Frame inline={!!traceId}>
      <div className="lab-intro">
        {traceId ? (
          <a href={'?investigation=' + id}>Open investigation separately ↗</a>
        ) : (
          <a href={'?check=' + d.check_id}>← {d.build} trace</a>
        )}
        <a href="?investigation">All investigations</a>
      </div>
      <header className="pane finding">
        <div className="kicker" role="status">
          {d.finding} · {meanings[d.finding]}
        </div>
        {traceId ? <h2>{d.summary}</h2> : <h1>{d.summary}</h1>}
        {d.trigger && !d.summary.includes(d.trigger.statement) && <p>{d.trigger.statement}</p>}
        {!waiting &&
          latest?.plan &&
          latest.status === 'verified' &&
          latest.verification?.verified === true &&
          !latest.applied && (
            <button
              type="button"
              className="next-action"
              onClick={() => {
                if (current !== latest.id) location.hash = view(latest.id);
                else {
                  focus.current?.focus();
                  focus.current?.scrollIntoView?.({ block: 'start' });
                }
              }}
            >
              Review verified plan
            </button>
          )}
        {!waiting && !proposal && !code && !latest?.plan && d.code.length > 0 && (
          <a className="next-action" href={view(d.code[0].id)}>
            Propose a fix
          </a>
        )}
      </header>
      {d.error && <p role="alert">{d.error}</p>}
      {issue && (
        <div role="alert">
          <p>{issue}</p>
          {!stale && <a href={location.href}>Reload investigation</a>}
        </div>
      )}
      {(waiting || events.length > 0) && (
        <details className="pane updates" open={waiting}>
          <summary>{waiting ? 'Running checks…' : 'Progress log'}</summary>
          <ol aria-live="polite">
            {events.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </details>
      )}
      {!active && <Findings data={d} />}
      <nav className="lab-tabs" aria-label="Investigation evidence">
        {[
          ['experiments', 'Experiments'],
          ['writes', 'Writes'],
          ...d.code.map((c, i) => [c.id, 'Code' + (i ? ' ' + (i + 1) : '')]),
          ...d.proposals.map((p) => [
            p.id,
            (p.applied ? 'Fix result' : p.plan ? 'Review fix plan' : 'Change') +
              ' ' +
              p.id +
              ' · ' +
              (p.applied?.status || p.status),
          ]),
        ].map(([key, title]) => (
          <a href={view(key)} key={key} aria-current={current === key ? 'page' : undefined}>
            {title}
          </a>
        ))}
      </nav>
      <div className={'lab-grid' + (proposal || code ? ' review-mode' : '')}>
        <aside className="pane ledger" aria-label="Suspects">
          <h2>Suspects</h2>
          {d.suspects.map((s) => (
            <article key={s.id}>
              <div className="kicker" aria-live="polite">
                {s.status}
              </div>
              <h3>{s.status === 'rejected' ? <s>{s.title}</s> : s.title}</h3>
              <p>{s.prediction}</p>
              <p>{s.reason}</p>
              {s.evidence.length > 0 && (
                <details>
                  <summary>Evidence</summary>
                  {s.evidence.map((e, i) => (
                    <a key={i} href={e.kind === 'check' ? '?check=' + d.check_id : view(e.id)}>
                      {e.text}
                    </a>
                  ))}
                </details>
              )}
            </article>
          ))}
        </aside>
        <div className="lab-focus" ref={focus} tabIndex={-1}>
          {proposal ? (
            <FixReview
              key={proposal.id}
              p={proposal}
              act={act}
              busy={waiting}
              base={base}
              stale={stale.startsWith('/proposals/' + proposal.id + '/')}
              blocked={disabled.has('/proposals/' + proposal.id + '/apply')}
            />
          ) : code ? (
            <Source key={code.id} code={code} act={act} busy={waiting} />
          ) : (
            <Lab data={d} current={current} />
          )}
        </div>
        <aside className="pane facts">
          <h2>Test conditions</h2>
          <p>{d.rule_statement}</p>
          <h3>Limits</h3>
          <ul>
            {d.limits.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
          <h3>AI assistance</h3>
          {d.ai.status === 'ready' ? (
            <>
              <p>Code excerpts and evidence go to {d.ai.model}.</p>
              <button disabled={waiting} onClick={() => act('/ask-ai')}>
                Ask AI
              </button>
            </>
          ) : (
            <p>{d.ai.message}</p>
          )}
        </aside>
      </div>
    </Frame>
  );
}
