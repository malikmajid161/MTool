import { useEffect, useRef, useState } from 'react';
import type { Run, StageId } from '../../contracts/evidence';
import { display, stageNames } from './CheckResult';

export interface Selection { run: Run; stage: StageId; trigger: HTMLButtonElement }

export function EvidenceDrawer({ selection, onClose, build }: { build?: string; selection: Selection; onClose: () => void }) {
  const { run, stage, trigger } = selection;
  const drawer = useRef<HTMLElement>(null);
  const [imageError, setImageError] = useState(false);
  useEffect(() => {
    drawer.current?.querySelector<HTMLButtonElement>('button')?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      if (event.key === 'Tab') {
        const controls = drawer.current?.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]');
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous; trigger.focus(); };
  }, [onClose, trigger]);
  const rawId = run.api.fields.order_id ?? run.browser.fields.order_id ?? run.database.fields.order_id;
  return <div className="drawer-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="drawer" ref={drawer} role="dialog" aria-modal="true" aria-labelledby="drawer-title">
      <header className="drawer-header"><div><p className="eyebrow">{build && <>{build} · </>}{run.run_id.replace('-', ' ')} · {run.label}</p><h2 id="drawer-title">{stageNames[stage]} evidence</h2></div><button onClick={onClose}>Close <span aria-hidden="true">×</span></button></header>
      <div className="drawer-content">
        {stage === 'browser' && <><h3>Outcome</h3><p>{display(run.browser.outcome)}</p><p className="muted">{run.browser.observed_at}</p><h3>Screenshot</h3>{run.browser.screenshot && !imageError ? <img className="screenshot" src={run.browser.screenshot} alt={`Browser capture for ${run.run_id}: ${display(run.browser.outcome)}`} onError={() => setImageError(true)} width="900" height="600" /> : <p>No screenshot is available.</p>}<Raw title="Fields" value={run.browser.fields} /></>}
        {stage === 'api' && <><h3>Request</h3><p className="mono">{run.api.method} {run.api.path} · Status {display(run.api.status)}</p><p className="muted">{run.api.observed_at}</p><Raw title="Request body" value={run.api.request_body} /><Raw title="Response" value={run.api.response_body} copy="Copy response" /></>}
        {stage === 'database' && <><Raw title="SQL" value={run.database.sql} copy="Copy SQL" /><Raw title="Parameters" value={run.database.params} />
          {run.database.changed_after_first_reading && <p className="changed-notice">Changed after first reading. Changed values are marked below.</p>}
          {run.database.readings.length === 0 && <p>No database readings were captured.</p>}
          {run.database.readings.map((reading, index) => {
            const changedFields = run.database.changed_fields ?? [];
            const fields = [...new Set([...Object.keys(reading.row ?? {}), ...changedFields])];
            const isFinalReading = index > 0 && index === run.database.readings.length - 1;
            return <section className="reading" key={`${reading.observed_at}-${index}`}>
              <h3>Reading at <time>{reading.observed_at}</time></h3>
              {!reading.row && <p>No row exists</p>}
              {fields.length > 0 && <dl className="reading-fields">
                {fields.map(field => {
                  const changed = isFinalReading && changedFields.includes(field);
                  return <div key={field} className={changed ? 'changed' : ''}>
                    <dt>{field}{changed && <span> · changed</span>}</dt>
                    <dd>{display(reading.row?.[field])}</dd>
                  </div>;
                })}
              </dl>}
            </section>;
          })}
        </>}
        <section className="evidence-section"><h3>Raw order ID</h3><p className="mono">{display(rawId)}</p>{rawId != null && <CopyButton label="Copy raw ID" text={String(rawId)} />}</section>
        <section className="evidence-section"><h3>Evidence links</h3>{run.links.length ? <ul className="links-list">{run.links.map((link, index) => <li key={index}><span>{link.from} → {link.to}</span><p><code>{link.field}</code> {link.basis === 'exact' ? 'matches exactly' : link.basis === 'missing' ? 'is missing on one side' : 'does not match'}</p><code>{display(link.value)}</code></li>)}</ul> : <p>No evidence links were captured.</p>}</section>
        <section className="evidence-section"><h3>Related backend logs</h3>{run.logs.length ? run.logs.map((line, index) => <pre key={index}>{line}</pre>) : <p>No log line contains this order ID</p>}</section>
        {run.problems.length > 0 && <section className="evidence-section"><h3>Collection problems</h3>{run.problems.map(problem => <p key={problem}>{problem}</p>)}</section>}
      </div>
    </section>
  </div>;
}

function Raw({ title, value, copy }: { title: string; value: unknown; copy?: string }) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? 'Missing';
  return <section className="raw"><div className="raw-heading"><h3>{title}</h3>{copy && <CopyButton text={text} label={copy} />}</div><pre tabIndex={0}>{text}</pre></section>;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [message, setMessage] = useState('');
  return <span className="copy-control"><button onClick={async () => { try { await navigator.clipboard.writeText(text); setMessage('Copied'); } catch { setMessage('Copy failed. Select the evidence and copy it manually.'); } }}>{message === 'Copied' ? 'Copied' : label}</button><span className={message === 'Copied' ? 'sr-only' : 'copy-message'} role="status">{message}</span></span>;
}
