import { JsonRepair } from './JsonRepair';
import { DisclosureIcon } from './DisclosureIcon';
import { ToolProgress, duration } from './ToolProgress';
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
import { refreshShortcut, rememberRun } from './RunReturn';
import { Findings } from './ReportDetails';
import { request } from './api';
import './toolbox.css';

const glyphs = {
  browser:'M3 4h18v16H3zM3 9h18M6 6.5h1',
  api:'M8 6l-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
  database:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  logs:'M4 3h16v18H4zM8 8h8m-8 4h8m-8 4h4',
  ai:'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
};
const categories = { browser:'Browser & tests', api:'API', database:'Database', logs:'Logs & traces', ai:'AI' };
const toolsArt:Record<string,string> = {
  playwright:'M4 3l16 9-7 1 4 7-4 2-4-7-5 5z',
  'playwright-record':'M12 2a10 10 0 1 0 .01 0M12 8a4 4 0 1 0 .01 0',
  vitest:'M8 3h8m-6 0v7l-6 10h16l-6-10V3M8 15h8',
  'testing-library':'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
  storybook:'M3 4h6l3 2 3-2h6v15h-6l-3 2-3-2H3zm9 2v15',
  axe:'M12 2a2 2 0 1 0 .1 0M3 8l9 2 9-2m-9 2v4l-5 8m5-8 5 8',
  lighthouse:'M3 19a10 10 0 1 1 18 0H3Zm9-4 5-6',
  pytest:'M4 3h16v18H4zM8 12l3 3 5-6',
  bruno:'M3 4l18 8-18 8 4-8zm4 8h14',
  'bruno-collection':'M3 6h6l3 3h9v11H3zM5 3h6l3 3h6',
  ajv:'M8 3H5v7l-3 2 3 2v7h3m8-18h3v7l3 2-3 2v7h-3M8 12l3 3 5-6',
  prism:'M12 3 2 20h20zM7 12h10',
  msw:'M3 6h18v12H3zM6 12h2l2-3 4 6 2-3h2',
  wiremock:'M4 8h7v7H4zM13 8h7v7h-7zM7 5v3m10 7v4',
  microcks:'M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h4',
  schemathesis:'M4 6h7v12h9m-4-4 4 4-4 4M4 18h4m6-12h6l-4-4m4 4-4 4',
  k6:'M3 20V9m6 11V5m6 15v-8m6 8V2',
  duckdb:'M4 3h16v18H4zM4 9h16M4 15h16M10 9v12',
  flyway:'M3 7h18l-5-5m5 5-5 5M21 17H3l5-5m-5 5 5 5',
  'prisma-studio':'M4 16 17 3l4 4-13 13H4zM14 6l4 4',
  react:'M8 4H3v16h5m8-16h5v16h-5M9 12h6',
  sentry:'M12 3 2 21h20zM12 9v5m0 2v2',
  opentelemetry:'M4 3h5v5H4zM15 16h5v5h-5zM6 8v10h9',
  'opentelemetry-requests':'M3 5h18v15H3zM8 11l4 4 4-4m-4-5v9',
  loki:'M9 3a7 7 0 1 0 .01 0M14 15l7 7M6 8h6M6 12h4',
  jaeger:'M12 5a8 8 0 1 0 .01 0M9 2h6m-3 7v5l4 2',
  promptfoo:'M3 4h18v13H9l-6 4zM8 10l3 3 5-5',
  langfuse:'M2 12h4l3-8 5 16 3-8h5',
  ollama:'M3 4h18v13H3zM8 21h8m-4-4v4M7 9h10',
  netron:'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  mlflow:'M3 3v18h18M6 16l5-7 4 3 6-8',
};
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
    <section className="tool-detail">
      <div className="tool-description">
        <div className="tool-identity">
          <svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="1.7" fill="none"><path d={toolsArt[tool.id] || glyphs[tool.group]}/></svg>
          <span className="state-tag" data-state={tool.state}>{tool.state.replaceAll('_',' ')}</span>
        </div>
      <h2>{tool.name}</h2>
      <p>{tool.what}</p>
      {safeLink(tool.docs) && (
        <a href={safeLink(tool.docs)} target="_blank" rel="noopener noreferrer">
          Documentation ↗
        </a>
      )}
      {tool.message && <p>{tool.message}</p>}
      </div>
      {tool.state === 'needs_install' && tool.install && (
        <div className="install-block">
          <h3>Installation</h3>
          <p>Install from {tool.install.from} in Mtool</p>
          <pre>{tool.install.packages.join('\n')}</pre>
          <button className="primary" disabled={busy} onClick={() => start(root + '/install', {})}>
            {busy ? 'Installing...' : 'Install tool'}
          </button>
        </div>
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

function Result({ run,check,busy,install,folder }: { folder?:string;run: ToolRun;install?:ToolInfo['install'];check?:(inputs:Record<string,string>)=>void;busy?:boolean }) {
  return (
    <article className="tool-result">
      {run.status === 'running' ? <header className="active-run">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12h4l3-8 4 16 3-8h4"/>
        </svg>
        <h2>{run.tool_name}</h2>
        <span>{run.status}</span>
      </header> : <>
      <div className="proof-strip">
        <b>{run.tool_name}</b>
        <b>{run.outcome || run.status}</b>
      </div>
      <h2>{run.summary}</h2></>}
      {run.status === 'running' ? <ToolProgress key={run.run_id} id={run.run_id} start={run.started_at} install={install} /> :
        Number.isFinite(run.duration_ms) && <small>Duration {duration(run.duration_ms)}</small>}
      {run.error && <p role="alert">{run.error}</p>}
      {run.metrics.map((metric, i) => (
        <p key={i}>
          {metric.name} · {metric.value} {metric.unit}
          {metric.limit !== null && ' · limit ' + metric.limit}
        </p>
      ))}
      {check && run.tool_id==='ajv' && run.outcome==='failed' &&
        <JsonRepair key={run.run_id} inputs={run.inputs} check={check} busy={!!busy}/>}
      <Findings folder={folder} problems={run.problems} />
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
          <summary><DisclosureIcon name="terminal"/>Tool output</summary>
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
        <Result folder={folder} run={step} key={step.run_id} />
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
  const groups = [...new Set(tools.map(t=>t.group))];
  const [group, filter] = useState('');
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<ToolRun>();
  const [id, view] = useState(() => {
    const run = new URLSearchParams(location.search).get('run');
    return run && /^[\w-]{1,128}$/.test(run) ? run : '';
  });
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has('tools')) return;
    if (id) params.set('run',id);
    else params.delete('run');
    window.history.replaceState(window.history.state, '', '?' + params.toString() + location.hash);
    refreshShortcut();
  }, [id]);
  const [version, refresh] = useState(0);
  const [retry, setRetry] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const tool = tools.find((t) => t.id === selected);
  const active = query.trim() ? '' : group || groups[0];
  const list = tools.filter(
    (t) =>
      (!active || t.group === active) &&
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
        if (report.status === 'running') {
          rememberRun('run',id);
          timer = window.setTimeout(update, 1200);
        } else refresh((n) => n + 1);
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
        rememberRun('run',response.run_id);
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
  const origin = useRef<HTMLButtonElement | null>(null);
  function focus() {
    const trigger = document.activeElement;
    if (trigger instanceof HTMLButtonElement) origin.current = trigger;
    requestAnimationFrame(()=>panel.current?.focus());
  }
  function back() {
    choose('');
    view('');
    setRun(undefined);
    fail('');
    requestAnimationFrame(()=>origin.current?.focus());
  }
  return (
    <div className="workbench trace desk">
      <a className="skip-link" href="#main">Skip to toolbox</a>
      <Header />
      <main id="main">
        <div className="project-hub toolbox">
          <header>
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
            <aside hidden={!!tool || !!id}>
              <h2>Choose a tool</h2>
              <input
                type="search"
                aria-label="Search tools"
                placeholder="Search tools"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="tool-groups" role="group" aria-label="Tool category">
                {groups.map(g=><button key={g} type="button" aria-pressed={active===g}
                  onClick={()=>{search('');filter(g)}}>
                  <svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none">
                    <path d={glyphs[g]} />
                  </svg>
                  {categories[g]}
                </button>)}
              </div>
              <div className="tool-list" key={active}>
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
                    <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" fill="none">
                      <path d={toolsArt[t.id] || glyphs[t.group]} />
                    </svg>
                    <strong>{t.name}</strong>
                    <small className="state-tag" data-state={t.state}>{t.state.replaceAll('_', ' ')}</small>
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
              {(tool || id) && <button className="back-tools" disabled={busy} onClick={back}>Back to tools</button>}
              {busy && <p role="status" className="processing-status">Waiting for the tool...</p>}
              {tool && (
                <ToolForm tool={tool} key={tool.id} busy={busy} start={start} />
              )}
              {run ? (
                <Result folder={project?.folder} run={run} install={tools.find(t=>t.id===run.tool_id)?.install} busy={busy} check={inputs=>start('/api/toolbox/ajv/runs',{inputs})}/>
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
            </div>
              <details className="past-runs">
              <summary>Run history ({history.length})</summary>
              {!history.length && <p>Select a tool to start a run.</p>}
              {history.map((item) => (
                <button
                  key={item.run_id}
                  className="review-row history-entry"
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
                  <span className="state-tag" data-state={item.outcome || item.status}>{item.outcome || item.status}</span>
                  <small>{item.summary}</small>
                  <time dateTime={item.started_at} title={new Date(item.started_at).toLocaleString()}>
                    {new Date(item.started_at).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}
                  </time>
                </button>
              ))}
              </details>
          </div>
        </div>
      </main>
    </div>
  );
}
