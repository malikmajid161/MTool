import { DisclosureIcon } from './DisclosureIcon';
import { useState } from 'react';
import type { Proposal, VerificationPhase, CodeLocation } from '../../contracts/investigation';
import { post } from './api';

export type Act = (suffix: string, body?: unknown) => Promise<void>;

export function Source({ code, act, busy }: { code: CodeLocation; act: Act; busy: boolean }) {
  const before = code.lines
    .slice(code.start_line - code.first_line, code.end_line - code.first_line + 1)
    .join('\n');
  const [after, edit] = useState(before);
  const [why, explain] = useState('');
  return (
    <section className="pane">
      <h2>Source location</h2>
      <p>
        <code>{code.file}</code>
      </p>
      {code.match === 'mention' && <p>Related name only. This line is not proven to be involved.</p>}
      <pre className="source">
        {code.lines.map((line, i) => {
          const n = i + code.first_line;
          return (
            <span key={n} className={n >= code.start_line && n <= code.end_line ? 'match' : ''}>
              <b>{n}</b>
              {line}
              {'\n'}
            </span>
          );
        })}
      </pre>
      <label>
        Proposed replacement for lines {code.start_line}–{code.end_line}
        <textarea spellCheck={false} rows={5} value={after} onChange={(e) => edit(e.target.value)} />
      </label>
      <label>
        Why should this work?
        <textarea rows={2} value={why} onChange={(e) => explain(e.target.value)} />
      </label>
      <button
        className="primary"
        disabled={busy || !why.trim() || after === before || !before}
        onClick={() => act('/proposals', { file: code.file, before, after, explanation: why })}
      >
        Review change
      </button>
    </section>
  );
}
function Phase({ phase }: { phase: VerificationPhase }) {
  return (
    <div className="phase">
      <h3>
        {phase.phase} · {phase.passed ? 'Passed' : 'Failed'}
      </h3>
      {phase.cases.map((c, i) => (
        <div key={i}>
          <b>{c.label}</b> · {c.role} · {c.outcome}
          <p>{c.message}</p>
        </div>
      ))}
    </div>
  );
}
function List({ title, values }: { title: string; values: string[] }) {
  return (
    <div>
      <h3>{title}</h3>
      <ul>
        {values.map((v, i) => (
          <li key={i}>{v}</li>
        ))}
      </ul>
    </div>
  );
}

export function FixReview({
  p,
  act,
  busy,
  base,
  stale,
  blocked,
}: {
  p: Proposal;
  act: Act;
  busy: boolean;
  base: string;
  stale: boolean;
  blocked: boolean;
}) {
  const path = '/proposals/' + encodeURIComponent(p.id);
  const { plan, applied, verification } = p;
  const [copy, setCopy] = useState('Copy change');
  const [name, setName] = useState('');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [reviewed, review] = useState(false);
  async function save() {
    setSaving(true);
    try {
      await post('/api/recipes', { name, investigation_id: base.split('/').at(-1) });
      setSaved('Recipe saved.');
    } catch (e) {
      setSaved((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="pane fix">
      <div className="kicker">
        {p.author} · {p.status}
      </div>
      <h2>{applied ? 'Fix result' : plan ? 'Review the fix plan' : 'Review the change'}</h2>
      <code>{p.file}</code>
      <p>{p.explanation}</p>
      <pre className="source" aria-label="Proposed diff">
        {p.diff.split('\n').map((line, i) => (
          <span key={i} className={line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : ''}>
            {line}
            {'\n'}
          </span>
        ))}
      </pre>
      {plan && !applied && (
        <>
          <h3>What will change</h3>
          <ol>
            {plan.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <div className="scope-grid">
            <List title="Tested" values={plan.tested} />
            <List title="Not tested" values={plan.not_tested} />
          </div>
          {!stale && !blocked && (
            <div className="approval">
              <p>
                This will change <code>{plan.file}</code> in your project and run the listed checks.
              </p>
              <button
                type="button"
                className="primary"
                disabled={
                  busy ||
                  !plan.plan_id.trim() ||
                  !plan.steps.length ||
                  !plan.tested.length ||
                  plan.steps.some((s) => !s.trim()) ||
                  !p.diff.trim() ||
                  plan.file !== p.file ||
                  verification?.verified !== true ||
                  p.status !== 'verified'
                }
                onClick={() => act(path + '/apply', { plan_id: plan.plan_id })}
              >
                Approve and fix
              </button>
            </div>
          )}
        </>
      )}
      {applied && (
        <div className="applied">
          <h3>{applied.status.replaceAll('_', ' ')}</h3>
          <p role={['failed', 'interrupted'].includes(applied.status) ? 'alert' : 'status'}>
            {applied.message}
          </p>
          {applied.status === 'rolled_back' && (
            <p>The original file is back. Review the case outcomes below.</p>
          )}
          {applied.check && <Phase phase={applied.check} />}
          {applied.status === 'applied' && (
            <a href={base + path + '/report'} download>
              Download report
            </a>
          )}
          {['applied', 'failed', 'interrupted'].includes(applied.status) && (
            <button type="button" disabled={busy} onClick={() => act(path + '/undo')}>
              Undo fix
            </button>
          )}
        </div>
      )}
      {((!plan && !applied) || stale) && p.status !== 'running' && (
        <div className="approval">
          <p>This runs the changed code on your computer. Your project files stay as they are.</p>
          <button disabled={busy || !p.diff.trim()} className="primary" onClick={() => act(path + '/run')}>
            {stale ? 'Test again' : 'Run in a temporary copy'}
          </button>
        </div>
      )}
      {verification && (
        <>
          <h3>Verification in a temporary copy</h3>
          <p>{verification.conclusion}</p>
          <div className="phase-track">
            {verification.phases.map((phase, i) => (
              <span key={phase.phase}>
                {i > 0 && ' → '}
                {phase.phase} · {phase.expected}
              </span>
            ))}
          </div>
          <details open={reviewed} onToggle={(e) => review(e.currentTarget.open)}>
            <summary><DisclosureIcon name="list"/>Review test cases</summary>
            {verification.phases.map((phase) => (
              <Phase key={phase.phase} phase={phase} />
            ))}
          </details>
          {verification.verified && (
            <div className="save-tools">
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(p.after);
                    setCopy('Copied');
                  } catch {
                    setCopy('Copy failed. Try again');
                  }
                }}
              >
                {copy}
              </button>
              <label>
                Recipe name
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <button disabled={busy || saving || !name.trim()} onClick={save}>
                Save as recipe
              </button>
              <p role="status">{saved}</p>
              {saved==='Recipe saved.'&&<a href="?recipes">Open saved recipes</a>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
