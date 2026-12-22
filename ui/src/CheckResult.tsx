import type { Check, RuleResult, Scalar, Run, StageId } from '../../contracts/evidence';

export const stageNames: Record<StageId, string> = { browser: 'Browser', api: 'API', database: 'Database' };
export const display = (value: Scalar | undefined) => value == null ? 'Missing' : String(value);
export type OpenEvidence = (run: Run, stage: StageId, trigger: HTMLButtonElement) => void;

const headlines = {
  PASS: 'Rule held in all three runs',
  VIOLATION: 'Rule broken',
  UNSTABLE: 'Working case is not stable',
  BASELINE_FAILED: 'Working case already breaks the rule',
  INCONCLUSIVE: 'Not enough evidence',
};

export function Joint({ outcome, left, right, leftName = 'API', rightName = 'Database' }: {
  outcome: RuleResult['outcome']; left: Scalar; right: Scalar; leftName?: string; rightName?: string;
}) {
  const text = outcome === 'held' ? 'equals' : outcome === 'violated' ? 'does not equal' : 'not evaluated against';
  return <svg className={`joint ${outcome}`} viewBox="0 0 120 40" role="img" aria-label={`${leftName} ${display(left)} ${text} ${rightName} ${display(right)}`}>
    {outcome === 'violated' ? <><path d="M0 17 H55" /><path className="joint-end" d="M65 23 H120" /></> : <path strokeDasharray={outcome === 'not_evaluated' ? '4 4' : undefined} d="M0 20 H120" />}
    <rect x="48" y="8" width="24" height="24" />
    <text x="60" y="26" textAnchor="middle" aria-hidden="true">{outcome === 'held' ? '=' : outcome === 'violated' ? '≠' : '?'}</text>
  </svg>;
}

export function CheckResult({ check, onEvidence }: { check: Check; onEvidence: OpenEvidence }) {
  if (check.status === 'error') return <section className="result error-result"><p className="eyebrow">Check error</p><h1>{check.summary}</h1><p role="alert">{check.error}</p><p>Review the error, then run the check again.</p></section>;

  const violation = check.violation;
  const runs = [...check.runs.filter(run => run.role === 'working'), ...check.runs.filter(run => run.role === 'failing')];
  const tone = check.verdict?.toLowerCase().replace('_', '-') ?? 'inconclusive';
  return <>
    <section className={`result ${tone}`}>
      <div className="result-heading">
        <div>
          <p className="eyebrow">{check.build} <span aria-hidden="true">/</span> <time dateTime={check.started_at}>{new Date(check.started_at).toLocaleString()}</time></p>
          {check.verdict && <span className={`verdict ${tone}`} data-testid="verdict">{check.verdict.replace('_', ' ')}</span>}
          <h1>{check.verdict ? headlines[check.verdict] : 'Check is running'}{violation && <>, first seen at {stageNames[violation.observed_at]}</>}</h1>
        </div>
        {violation && <p className="limit">{violation.limit}</p>}
      </div>
      <p className="summary">{check.summary}</p>
      <p className="rule"><span>Rule</span> {check.rule.statement}</p>
      {violation && <div className="compared-values" data-testid="compared-values">
        <div><span>{stageNames[check.rule.left.stage]} · {check.rule.left.field}</span><strong>{display(violation.left)}</strong></div>
        <Joint outcome="violated" left={violation.left} right={violation.right} leftName={stageNames[check.rule.left.stage]} rightName={stageNames[check.rule.right.stage]} />
        <div><span>{stageNames[check.rule.right.stage]} · {check.rule.right.field}</span><strong>{display(violation.right)}</strong></div>
      </div>}
    </section>

    {runs.length > 0 && <section className="comparison" aria-labelledby="comparison-title">
      <div className="section-heading"><h2 id="comparison-title">Three-run comparison</h2><p>Select a stage to open its evidence</p></div>
      <div className="sheet">
        <div className="sheet-head"><span>Run / inputs</span><span>Browser</span><span>API</span><span aria-hidden="true" /><span>Database</span></div>
        {runs.map(run => <article className={`run ${run.rule.outcome}`} key={run.run_id} aria-label={run.run_id}>
          <header className="run-label"><span className="eyebrow">{run.run_id.replace('-', ' ')}</span><h3>{run.label}</h3><dl>{Object.entries(run.inputs).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{display(value)}</dd></div>)}</dl></header>
          {(['browser', 'api', 'database'] as const).map(stage => <StageCell key={stage} check={check} run={run} stage={stage} onEvidence={onEvidence} />)}
          <div className="row-joint"><Joint outcome={run.rule.outcome} left={run.rule.left} right={run.rule.right} /></div>
        </article>)}
      </div>
      {check.first_raw_difference && <aside className="raw-difference"><span className="eyebrow">First raw difference · {stageNames[check.first_raw_difference.stage]}</span><p><code>{check.first_raw_difference.field}</code>: <code>{display(check.first_raw_difference.working)}</code> → <code>{display(check.first_raw_difference.failing)}</code></p><p>Expected to differ: the inputs are different</p></aside>}
    </section>}
  </>;
}

function StageCell({ check, run, stage, onEvidence }: { check: Check; run: Run; stage: StageId; onEvidence: OpenEvidence }) {
  const primary = stage === 'browser' ? run.browser.outcome : stage === check.rule.left.stage ? run.rule.left : stage === check.rule.right.stage ? run.rule.right : null;
  const fields = check.comparison.filter(field => field.stage === stage && field.field !== 'outcome');
  return <button className={`stage-cell ${stage}`} aria-label={`Open evidence: ${run.run_id}, ${stageNames[stage]}`} onClick={event => onEvidence(run, stage, event.currentTarget)}>
    <span className="mobile-stage">{stageNames[stage]}</span>
    <span className={`stage-primary ${stage === 'browser' ? '' : 'mono'}`}>{display(primary)}</span>
    {stage === 'api' && <span className="stage-meta mono">{run.api.method} {run.api.path} · {display(run.api.status)}</span>}
    <dl className="stage-fields">{fields.map(field => <div key={field.field}>
      <dt>{field.field}{field.varies_between_working_runs && <span className="varies">varies</span>}</dt>
      <dd>{display(field.values[run.run_id])}</dd>
    </div>)}</dl>
    {!run[stage].captured && <span className="muted">Evidence not captured</span>}
    <span className="evidence-link">Open evidence <span aria-hidden="true">↗</span></span>
  </button>;
}
