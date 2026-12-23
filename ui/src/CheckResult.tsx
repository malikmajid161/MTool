import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Check, RuleResult, Scalar, Run, StageId, RunId, Verdict } from '../../contracts/evidence';

export const stageNames: Record<StageId, string> = { browser: 'Browser', api: 'API', database: 'Database' };
export const display = (value: Scalar | undefined) => value == null ? 'Missing' : String(value);
export const verdictNames: Record<Verdict, string> = { PASS: 'Pass', VIOLATION: 'Violation', UNSTABLE: 'Unstable', BASELINE_FAILED: 'Baseline failed', INCONCLUSIVE: 'Inconclusive' };
export type OpenEvidence = (run: Run, stage: StageId, trigger: HTMLButtonElement) => void;

function describeViolation(issue: NonNullable<Check['violation']>) {
  const readings = new Map([
    ['expected total', 'The project manifest expected'],
    ['api confirmed_total', 'The API confirmed'],
    ['browser displayed_total', 'The browser displayed'],
    ['database saved_total', 'The database saved'],
  ]);
  const left = readings.get(issue.left_label);
  const right = readings.get(issue.right_label);
  if (!left || !right || issue.left == null || issue.right == null) return issue.message;
  return left + ' ' + display(issue.left) + '. ' + right + ' ' + display(issue.right) + '.';
}

const headlines = {
  PASS: 'Every rule held in all three runs',
  VIOLATION: 'Rule broken',
  UNSTABLE: 'Working case is not stable',
  BASELINE_FAILED: 'Working case already breaks a rule',
  INCONCLUSIVE: 'Not enough evidence',
};

export function Joint({ outcome, left, right, leftName = 'API', rightName = 'Database', compact = false }: {
  outcome: RuleResult['outcome']; left: Scalar; right: Scalar; leftName?: string; rightName?: string; compact?: boolean;
}) {
  const text = outcome === 'held' ? 'equals' : outcome === 'violated' ? 'does not equal' : 'not evaluated against';
  const length = compact ? 48 : 120;
  const middle = length / 2;
  const symbol = outcome === 'held' ? '=' : outcome === 'violated' ? '≠' : '?';
  return <span className={`joint ${outcome}${compact ? ' compact' : ''}`} role="img" aria-label={`${leftName} ${display(left)} ${text} ${rightName} ${display(right)}`}>
    <svg className="joint-horizontal" viewBox={`0 0 ${length} 40`} aria-hidden="true">
      {outcome === 'violated' ? <><path d={`M0 17 H${middle - 10}`} /><path className="joint-end" d={`M${middle + 10} 23 H${length}`} /></> : <path strokeDasharray={outcome === 'not_evaluated' ? '4 4' : undefined} d={`M0 20 H${length}`} />}
      <text x={middle} y="26" textAnchor="middle">{symbol}</text>
    </svg>
    <svg className="joint-vertical" viewBox={`0 0 40 ${length}`} aria-hidden="true">
      {outcome === 'violated' ? <><path d={`M23 0 V${middle - 10}`} /><path className="joint-end" d={`M17 ${middle + 10} V${length}`} /></> : <path strokeDasharray={outcome === 'not_evaluated' ? '4 4' : undefined} d={`M20 0 V${length}`} />}
      <text x="20" y={middle + 6} textAnchor="middle">{symbol}</text>
    </svg>
  </span>;
}

export function CheckResult({ check, buildLabel, onEvidence, investigation }: { investigation?: ReactNode; buildLabel?: string; check: Check; onEvidence: OpenEvidence }) {
  const [expanded, setExpanded] = useState<Partial<Record<RunId, boolean>>>({});
  const [selectedRun, setSelectedRun] = useState<RunId>('failing');
  const [missingCapture,setMissingCapture] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (window.scrollY > 0) heading.current?.closest('.result')?.scrollIntoView?.({ block: 'start' });
  }, [check.check_id]);
  if (check.status === 'error') return <section className="result error-result"><p className="eyebrow">Check error</p><h1 ref={heading} tabIndex={-1}>{check.summary}</h1><p role="alert">{check.error}</p><p>Review the error, then run the check again.</p></section>;

  const violation = check.violation;
  const runs = [...check.runs.filter(run => run.role === 'working'), ...check.runs.filter(run => run.role === 'failing')];
  const changed = runs.find(run => run.role === 'failing');
  const failedRun = violation?.observed_at==='browser' ? runs.find(run=>run.run_id===violation.run_id) : undefined;
  const capture = failedRun?.browser.screenshot;
  const tone = check.verdict?.toLowerCase().replace('_', '-') ?? 'inconclusive';
  return <>
    <section className={`result ${tone}`}>
      <div className="result-heading">
        <div>
          <p className="eyebrow">{buildLabel ?? check.build} <span aria-hidden="true">/</span> <time dateTime={check.started_at}>{new Date(check.started_at).toLocaleString()}</time></p>
          {check.verdict && <span className={`verdict ${tone}`} data-testid="verdict">{verdictNames[check.verdict]}</span>}
          <h1 ref={heading} tabIndex={-1}>{check.verdict ? headlines[check.verdict] : 'Check is running'}{violation && <>, first seen at {stageNames[violation.observed_at]}</>}</h1>
        </div>
        {violation && <p className="limit"><b>At the time of this trace</b><br/>{violation.limit}</p>}
      </div>
      {(!check.verdict || violation || check.summary.replace(/\.$/, '') !== headlines[check.verdict]) && <div className="result-story">
        <div><h2>{check.verdict === 'PASS' ? 'Result' : 'What happened'}</h2><p>{violation ? describeViolation(violation) : check.summary}</p></div>
        {violation && <div><h2>Where it appeared</h2><p>{stageNames[violation.observed_at]} · {runs.find(run => run.run_id === violation.run_id)?.label ?? violation.run_id}</p></div>}
      </div>}
      {check.verdict === 'PASS' && changed && <div className="result-story">
        <div><h2>Changed input</h2><p>{changed.label}</p></div>
        <div><h2>Browser result</h2><p>{display(changed.browser.outcome)}</p></div>
      </div>}
      <p className="rule"><span>Expected behavior</span> {violation?.statement ?? check.rule.statement}</p>
      {changed && <>
        <h2 className="health-heading">Health review</h2>
        <p className="muted">Changed input · {changed.label}. Select a stage for the captured evidence.</p>
        <div className="trace-path" role="group" aria-label="Changed input path">
          {(['browser','api','database'] as const).map(stage=>{
            const rules=changed.stage_results.filter(result=>check.stage_rules.some(rule=>rule.id===result.rule_id&&rule.right.source===stage));
            return <button key={stage} data-observed={violation?.observed_at===stage} onClick={e=>{setSelectedRun(changed.run_id);onEvidence(changed,stage,e.currentTarget)}}>
              <b>{stageNames[stage]}{stage==='browser'?' · UI':''}</b>
              {stage==='api'&&changed.api.captured&&<span>{changed.api.method} {changed.api.path} · HTTP {display(changed.api.status)}</span>}
              {stage==='browser'&&<span>{display(changed.browser.outcome)}</span>}
              {rules.map(result=><span key={result.rule_id}>{result.right_label} <strong>{display(result.right)}</strong>
                <small className={result.outcome}>{{held:'Rule held',violated:'Rule broken',not_evaluated:'Not evaluated'}[result.outcome]}</small>
              </span>)}
              {!rules.length&&<span>No stage rule recorded</span>}
              {violation?.observed_at===stage&&<small>First seen here</small>}
            </button>
          })}
        </div>
      </>}
      {violation && <div className="compared-values" data-testid="compared-values">
        <div><span>{violation.left_label}</span><strong>{display(violation.left)}</strong></div>
        <Joint outcome="violated" left={violation.left} right={violation.right} leftName={violation.left_label} rightName={violation.right_label} />
        <div><span>{violation.right_label}</span><strong>{display(violation.right)}</strong></div>
      </div>}
      {failedRun && <div className="failure-capture">
        <div><h2>What the user saw</h2>
          <p>{failedRun.label}</p>
          <p>{violation?.right_label} <strong>{display(violation?.right)}</strong></p>
          <p>{violation?.left_label} <strong>{display(violation?.left)}</strong></p>
        </div>
        {capture && !missingCapture && /^[\w-]+$/.test(check.check_id) && capture==='/api/checks/'+check.check_id+'/screenshots/'+failedRun.run_id ?
          <a href={capture} target="_blank" rel="noopener" aria-label="Open full screenshot">
            <img src={capture} alt="Screenshot of the browser failure" onError={()=>setMissingCapture(true)}/>
            Open full screenshot
          </a> : <p>No screenshot is available.</p>}
      </div>}
    </section>

    {investigation}
    {runs.length > 0 && <section className="comparison" aria-labelledby="comparison-title">
      <div className="section-heading"><h2 id="comparison-title">Three-run comparison</h2><p>Select a stage to open its evidence</p></div>
      <div className="sheet">
        <div className="sheet-head"><span>Run / inputs</span><span>Browser</span><span>API</span><span aria-hidden="true" /><span>Database</span></div>
        {runs.map(run => <article className={`run ${run.rule.outcome}`} key={run.run_id} aria-label={run.run_id}>
          <header className="run-label"><span className="eyebrow">{run.role === 'failing' ? 'Changed input' : run.run_id.replace('-', ' ')}</span><h3>{run.label}</h3>
            <span className="run-outcome">{{ held: 'Rule held', violated: 'Rule broken', not_evaluated: 'Not evaluated' }[run.rule.outcome]}</span>{expanded[run.run_id] && <dl>{Object.entries(run.inputs).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{display(value)}</dd></div>)}</dl>}<button className="fields-toggle" aria-expanded={!!expanded[run.run_id]} onClick={()=>setExpanded(current=>({...current,[run.run_id]:!current[run.run_id]}))}>{expanded[run.run_id]?'Fewer fields':'All fields'}</button></header>
          {(['browser', 'api', 'database'] as const).map(stage => <StageCell expanded={!!expanded[run.run_id]} key={stage} check={check} run={run} stage={stage} onEvidence={(...args) => { setSelectedRun(run.run_id); onEvidence(...args); }} />)}
          <div className="row-joint"><Joint outcome={run.rule.outcome} left={run.rule.left} right={run.rule.right} compact /></div>
        </article>)}
      </div>
      <StageResults runs={runs} selectedRun={selectedRun} onSelect={setSelectedRun} />
      {check.first_raw_difference && <aside className="raw-difference"><span className="eyebrow">First raw difference · {stageNames[check.first_raw_difference.stage]}</span><p><code>{check.first_raw_difference.field}</code>: <code>{display(check.first_raw_difference.working)}</code> → <code>{display(check.first_raw_difference.failing)}</code></p><p>Expected to differ: the inputs are different</p></aside>}
    </section>}
  </>;
}

function StageCell({ check, run, stage, onEvidence, expanded }: { expanded: boolean; check: Check; run: Run; stage: StageId; onEvidence: OpenEvidence }) {
  const primary = stage === 'browser' ? run.browser.outcome : run[stage].fields[stage === 'api' ? check.rule.left.field : check.rule.right.field];
  const fields = check.comparison.filter(field => field.stage === stage && field.field !== 'outcome' && (expanded || (field.differs_in_failing_case && field.kind !== 'identity' && !field.varies_between_working_runs && field.field !== (stage === 'api' ? check.rule.left.field : stage === 'database' ? check.rule.right.field : null))));
  return <button className={`stage-cell ${stage}`} onClick={event => onEvidence(run, stage, event.currentTarget)}>
    <span className="mobile-stage">{stageNames[stage]}</span>
    <span className={`stage-primary ${stage === 'browser' ? '' : 'mono'}`}>{display(primary)}</span>
    {check.violation?.run_id === run.run_id && check.violation.observed_at === stage && <span className="first-broken">First broken stage · first seen at {stageNames[stage]}</span>}
    {expanded && stage === 'api' && <span className="stage-meta mono">{run.api.method} {run.api.path} · {display(run.api.status)}</span>}
    <dl className="stage-fields">{fields.map(field => <div key={field.field}>
      <dt>{field.field}{field.kind !== 'identity' && field.varies_between_working_runs && <span className="varies">varies</span>}</dt>
      <dd>{display(field.values[run.run_id])}</dd>
    </div>)}</dl>
    {!run[stage].captured && <span className="muted">Evidence not captured</span>}
    <span className="evidence-link">Open evidence<span className="sr-only">: {run.run_id}, {stageNames[stage]}</span> <span aria-hidden="true">↗</span></span>
  </button>;
}

function StageResults({ runs, selectedRun, onSelect }: { runs: Run[]; selectedRun: RunId; onSelect: (id: RunId) => void }) {
  const run = runs.find(item => item.run_id === selectedRun) ?? runs[0];
  return <section className="stage-results" aria-labelledby="stage-results-title">
    <div className="section-heading">
      <h2 id="stage-results-title">Stage rules</h2>
      <label>Run<select aria-label="Run for stage rules" value={run.run_id} onChange={event => onSelect(event.target.value as RunId)}>
        {runs.map(item => <option key={item.run_id} value={item.run_id}>{item.run_id} · {item.label}</option>)}
      </select></label>
    </div>
    <ol>{run.stage_results.map(result => <li key={result.rule_id} className={result.outcome}>
      <div><h3>{result.statement}</h3><span>{result.outcome === 'held' ? 'Rule held' : result.outcome === 'violated' ? 'Rule broken' : 'Not evaluated'}</span></div>
      <div className="stage-result-values">
        <span>{result.left_label}<strong>{display(result.left)}</strong></span>
        <Joint outcome={result.outcome} left={result.left} right={result.right} leftName={result.left_label} rightName={result.right_label} />
        <span>{result.right_label}<strong>{display(result.right)}</strong></span>
      </div>
      <p>{result.message}</p>
    </li>)}</ol>
  </section>;
}
