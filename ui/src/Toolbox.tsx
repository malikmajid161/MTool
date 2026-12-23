import { useState, useEffect, useRef } from 'react';
import type {
  ToolInfo,
  ToolRun,
  ToolRunListItem,
  ToolSession,
  ProjectCheck,
} from '../../contracts/toolbox';
import type { Project } from '../../contracts/evidence';
import { Header } from './Header';
import { Findings } from './ExaminationReport';
import { request } from './api';
import './toolbox.css';

const key = encodeURIComponent;
function safeLink(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}
function ToolForm({
  tool,
  start,
  busy,
}: {
  tool: ToolInfo;
  start: (url: string, body: object) => void;
  busy: boolean;
}) {
  const root = '/api/toolbox/' + key(tool.id);
  return (
    <section>
      <div className="proof-strip">
        <b>{tool.group}</b>
        <b>{tool.state.replaceAll('_', ' ')}</b>
      </div>
      <h2>{tool.name}</h2>
      <p>{tool.what}</p>
      {safeLink(tool.docs) && (
        <a href={safeLink(tool.docs)} target="_blank" rel="noopener noreferrer">
          Documentation ↗
        </a>
      )}
      {tool.message && <p>{tool.message}</p>}
      {tool.state === 'needs_install' && tool.install && (
        <>
          <p>Install from {tool.install.from} in Mtool</p>
          <pre>{tool.install.packages.join('\n')}</pre>
          <button disabled={busy} onClick={() => start(root + '/install', {})}>
            Install tool
          </button>
        </>
      )}
      {tool.state === 'ready' && (
        <form
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget,
              values = new FormData(form);
            const inputs = Object.fromEntries(
              tool.fields.map((field) => [
                field.name,
                field.type === 'checkbox'
                  ? String(values.has(field.name))
                  : String(values.get(field.name) ?? ''),
              ]),
            );
            for (const el of form.querySelectorAll<HTMLInputElement>(
              'input[type=password]',
            ))
              el.value = '';
            start(root + '/runs', { inputs });
          }}
        >
          {tool.fields.map((f) => {
            const props = {
              name: f.name,
              required: f.required,
              'aria-label': f.label,
              defaultValue: f.default,
            };
            return (
              <label key={f.name}>
                {f.label}
                {f.type === 'textarea' ? (
                  <textarea {...props} rows={4} />
                ) : f.type === 'select' ? (
                  <select {...props}>
                    {f.options.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : f.type === 'checkbox' ? (
                  <input
                    aria-label={f.label}
                    type="checkbox"
                    name={f.name}
                    required={f.required}
                    defaultChecked={f.default === 'true'}
                  />
                ) : (
                  <input
                    {...props}
                    type={f.type === 'secret' ? 'password' : f.type}
                    defaultValue={f.type === 'secret' ? '' : f.default}
                    autoComplete={f.type === 'secret' ? 'new-password' : 'off'}
                  />
                )}
                {f.help && <small>{f.help}</small>}
              </label>
            );
          })}
          <button className="primary" disabled={busy}>
            {tool.serves ? 'Start server' : 'Run tool'}
          </button>
        </form>
      )}
    </section>
  );
}

function Result({ run }: { run: ToolRun }) {
  return (
    <article className="tool-result">
      <div className="proof-strip">
        <b>{run.tool_name}</b>
        <b>{run.outcome || run.status}</b>
      </div>
      <h2>{run.summary}</h2>
      {run.error && <p role="alert">{run.error}</p>}
      {run.metrics.map((metric, i) => (
        <p key={i}>
          {metric.name} · {metric.value} {metric.unit}
          {metric.limit !== null && ' · limit ' + metric.limit}
        </p>
      ))}
      <Findings problems={run.problems} />
      {run.tables.map((table, i) => (
        <div key={i} className="tool-table">
          <table>
            <caption>{table.title}</caption>
            <thead>
              <tr>
                {table.columns.map((c, j) => (
                  <th key={j}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, j) => (
                <tr key={j}>
                  {row.map((cell, k) => (
                    <td key={k}>{String(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {table.more > 0 && <p>{table.more} more rows omitted</p>}
        </div>
      ))}
      {run.text && (
        <details>
          <summary>Tool output</summary>
          <pre>{run.text}</pre>
        </details>
      )}
      {run.files.map((file) => (
        <p key={file}>
          <a
            download
            href={'/api/tool-runs/' + key(run.run_id) + '/files/' + key(file)}
          >
            {file}
          </a>
        </p>
      ))}
      {run.steps.map((step) => (
        <Result run={step} key={step.run_id} />
      ))}
    </article>
  );
}

type Checks = {
  checks: ProjectCheck[];
  unreadable: { file: string; message: string }[];
};
export function Toolbox() {
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [project, setProject] = useState<Project>();
  const [history, setHistory] = useState<ToolRunListItem[]>([]);
  const [sessions, setSessions] = useState<ToolSession[]>([]);
  const [checks, setChecks] = useState<Checks>();
  const [selected, choose] = useState('');
  const [query, search] = useState('');
  const [group, filter] = useState('');
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<ToolRun>();
  const [id, view] = useState('');
  const [version, refresh] = useState(0);
  const [retry, setRetry] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const tool = tools.find((t) => t.id === selected);
  const list = tools.filter(
    (t) =>
      (!group || t.group === group) &&
      [t.name, t.what, t.id]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  useEffect(() => {
    const c = new AbortController();
    const get = <T,>(path: string) =>
      request<T>('/api/' + path, { signal: c.signal });
    Promise.all([
      get<Project>('project'),
      get<ToolInfo[]>('toolbox'),
      get<ToolRunListItem[]>('tool-runs'),
      get<ToolSession[]>('tool-sessions'),
      get<Checks>('project-checks'),
    ])
      .then(([p, t, h, s, checks]) => {
        if (c.signal.aborted) return;
        if (
          !p.project_id ||
          ![t, h, s, checks.checks, checks.unreadable].every(Array.isArray)
        )
          throw Error('Cannot read this tool catalogue.');
        setProject(p);
        setTools(t);
        setHistory(h);
        setSessions(s);
        setChecks(checks);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(String(e));
      });
    return () => c.abort();
  }, [version]);
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    let timer: number;
    async function update() {
      try {
        const report = await request<ToolRun>('/api/tool-runs/' + key(id), {
          signal: c.signal,
        });
        if (c.signal.aborted) return;
        if (report.run_id !== id) throw Error('Unexpected run ID.');
        setRun(report);
        if (report.status === 'running')
          timer = window.setTimeout(update, 1200);
        else refresh((n) => n + 1);
      } catch (e) {
        if (!c.signal.aborted) fail(String(e));
      }
    }
    void update();
    return () => {
      c.abort();
      window.clearTimeout(timer);
    };
  }, [id, retry]);
  async function start(url: string, body: object) {
    if (!project?.project_id || busy) return;
    fail('');
    setBusy(true);
    try {
      const response = await request<{ run_id?: string }>(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, project_id: project.project_id }),
      });
      if (response.run_id) {
        setRun(undefined);
        view(response.run_id);
        choose('');
      } else refresh((n) => n + 1);
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  function focus() {
    panel.current?.focus();
  }
  return (
    <div className="workbench trace desk">
      <Header />
      <main id="main">
        <div className="project-hub toolbox">
          <header>
            <a href="/">← Home</a>
            <h1>Toolbox</h1>
            {project && (
              <p>
                Working folder · <code>{project.folder}</code>
              </p>
            )}
          </header>
          {error && (
            <p role="alert">
              {error}{' '}
              <button
                onClick={() => {
                  fail('');
                  refresh((n) => n + 1);
                  setRetry((n) => n + 1);
                }}
              >
                Retry
              </button>
            </p>
          )}
          {sessions.map((s) => (
            <p key={s.session_id}>
              {s.title}{' '}
              {safeLink(s.url) && (
                <a
                  href={safeLink(s.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open server ↗
                </a>
              )}{' '}
              <button
                disabled={busy}
                onClick={() =>
                  start('/api/tool-sessions/' + key(s.session_id) + '/stop', {})
                }
              >
                Stop server
              </button>
            </p>
          ))}
          <div className="tool-layout">
            <aside>
              <h2>Tools</h2>
              <input
                type="search"
                aria-label="Search tools"
                placeholder="Search tools"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <select
                aria-label="Tool category"
                value={group}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All categories</option>
                {[...new Set(tools.map((t) => t.group))].map((g) => (
                  <option key={g} value={g}>
                    {g.toUpperCase()}
                  </option>
                ))}
              </select>
              <div className="tool-list">
                {list.map((t) => (
                  <button
                    className="review-row"
                    key={t.id}
                    aria-pressed={selected === t.id}
                    disabled={busy}
                    onClick={() => {
                      choose(t.id);
                      setRun(undefined);
                      view('');
                      fail('');
                      focus();
                    }}
                  >
                    <strong>{t.name}</strong>
                    <small>{t.state.replaceAll('_', ' ')}</small>
                  </button>
                ))}
              </div>
              {!list.length && (
                <p>
                  {project
                    ? 'No matching tools.'
                    : error
                      ? 'Catalogue unavailable.'
                      : 'Loading tools…'}
                </p>
              )}
            </aside>
            <div className="hub-main" tabIndex={-1} ref={panel}>
              {tool && (
                <ToolForm tool={tool} key={tool.id} busy={busy} start={start} />
              )}
              {run ? (
                <Result run={run} />
              ) : id ? (
                <p role="status">Loading run…</p>
              ) : null}
              {checks?.checks.map((check) => (
                <details key={check.id}>
                  <summary>{check.name}</summary>
                  {check.steps.map((step, i) => (
                    <p key={i}>
                      {step.tool_id} · {step.title}
                    </p>
                  ))}
                  <button
                    disabled={busy}
                    onClick={() =>
                      start(
                        '/api/project-checks/' + key(check.id) + '/runs',
                        {},
                      )
                    }
                  >
                    Run saved check
                  </button>
                </details>
              ))}
              {checks?.unreadable.map((file) => (
                <p key={file.file}>
                  {file.file} · {file.message}
                </p>
              ))}
              <h2>Run history</h2>
              {!history.length && <p>Select a tool to start a run.</p>}
              {history.map((item) => (
                <button
                  key={item.run_id}
                  className="review-row"
                  disabled={busy}
                  onClick={() => {
                    choose('');
                    setRun(undefined);
                    view(item.run_id);
                    setRetry((n) => n + 1);
                    focus();
                  }}
                >
                  <strong>{item.title || item.tool_name}</strong>
                  <span>
                    {item.outcome || item.status} · {item.summary}
                  </span>
                  <small>
                    {item.tool_name} ·{' '}
                    {new Date(item.started_at).toLocaleString()}
                  </small>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
