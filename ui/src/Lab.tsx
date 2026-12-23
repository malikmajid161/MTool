import { useState } from 'react';
import type { Investigation } from '../../contracts/investigation';
import { EvidenceDrawer, type Selection } from './EvidenceDrawer';
import { view } from './InvestigationView';

export function Lab({ data: d, current }: { data: Investigation; current: string }) {
  const [drawer, open] = useState<Selection | null>(null);
  const inputs = [...new Set(d.experiments.flatMap((e) => Object.keys(e.inputs)))];
  const exp = d.experiments.find((e) => e.id === current) ?? d.experiments[0];
  const write = d.writes.find((w) => w.id === current);
  const lanes = [...new Set(d.writes.map((w) => w.application))];
  const offsets = d.writes.map((w) => w.offset_ms);
  const first = Math.min(...offsets);
  const duration = Math.max(...offsets) - first || 1;
  if (current === 'writes' || write)
    return (
      <section className="pane">
        <h2>Database writes</h2>
        {!d.writes.length && <p>No writes recorded.</p>}
        {lanes.map((lane) => (
          <div key={lane}>
            <h3>{lane}</h3>
            <ol
              className="timeline"
              onKeyDown={(e) => {
                const links = Array.from(e.currentTarget.querySelectorAll('a'));
                const direction = ['ArrowLeft', 'ArrowUp'].includes(e.key)
                  ? -1
                  : ['ArrowRight', 'ArrowDown'].includes(e.key)
                    ? 1
                    : 0;
                if (direction) {
                  e.preventDefault();
                  links[
                    (links.indexOf(document.activeElement as HTMLAnchorElement) + direction + links.length) %
                      links.length
                  ]?.focus();
                }
              }}
            >
              {d.writes
                .filter((w) => w.application === lane)
                .map((w) => (
                  <li key={w.id}>
                    <div className="axis">
                      <span style={{ left: (100 * (w.offset_ms - first)) / duration + '%' }} />
                    </div>
                    <a href={view(w.id)}>
                      {w.offset_ms} ms · {w.operation} {w.table}
                    </a>
                    {w.wrote_wrong_value && <p className="wrong">Wrong value written here</p>}
                    {w.changes.map((c) => (
                      <p key={c.field}>
                        <code>{c.field}</code> · {String(c.after)}
                      </p>
                    ))}
                    {write === w && (
                      <>
                        <pre>{w.statement}</pre>
                        {w.changes.map((c) => (
                          <p key={c.field}>
                            {c.field} · {String(c.before)} → {String(c.after)}
                          </p>
                        ))}
                      </>
                    )}
                  </li>
                ))}
            </ol>
          </div>
        ))}
      </section>
    );
  return (
    <section className="pane">
      <h2>Experiment matrix</h2>
      {!exp ? (
        <p>No experiments recorded yet.</p>
      ) : (
        <>
          <div className="matrix" tabIndex={0} role="region" aria-label="Experiment inputs">
            <table>
              <thead>
                <tr>
                  <th>Test</th>
                  {inputs.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {d.experiments.map((e) => (
                  <tr key={e.id} className={e === exp ? 'selected' : ''}>
                    <th>
                      <a href={view(e.id)}>{e.id}</a>
                    </th>
                    {inputs.map((k) => (
                      <td key={k}>
                        {e.kept.includes(k) ? (
                          <b>{String(e.inputs[k])}</b>
                        ) : (
                          <span className="muted">{String(e.inputs[k] ?? '—')}</span>
                        )}
                      </td>
                    ))}
                    <td>
                      {e.outcome}
                      {!e.executed && <small>Known from the check</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>{exp.question}</h3>
          <p>{exp.message}</p>
          {exp.run && (
            <div className="stage-buttons">
              {(['browser', 'api', 'database'] as const).map((stage) => (
                <button key={stage} onClick={(e) => open({ run: exp.run!, stage, trigger: e.currentTarget })}>
                  {stage} evidence
                </button>
              ))}
            </div>
          )}
          {exp.predictions.map((p, i) => (
            <div className="prediction" key={i}>
              <b>{d.suspects.find((s) => s.id === p.suspect_id)?.title ?? p.suspect_id}</b>
              <p>
                Predicted {p.predicts} · Observed {exp.outcome}
              </p>
              {exp.outcome === 'not_evaluated'
                ? '? Not evaluated'
                : p.predicts === exp.outcome
                  ? '✓ Matched'
                  : '× Not matched'}
            </div>
          ))}
        </>
      )}
      {drawer && <EvidenceDrawer selection={drawer} onClose={() => open(null)} />}
    </section>
  );
}
