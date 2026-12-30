import {useHiddenHistory} from './HistoryControls';
import {ProjectTitle} from './ProjectTitle';
import {refreshShortcut, rememberRun} from './RunReturn';
import { DisclosureIcon } from './DisclosureIcon';
import { Robot } from './Robot';
import { useEffect, useRef, useState } from 'react';
import type { HealthListItem } from '../../contracts/health';
import { request } from './api';
import { inspectFiles } from './inspectFiles';
import { unityReview } from './unityReview';
import { ProjectSetup } from './ProjectSetup';
import { RepositorySetup } from './RepositorySetup';
import { RemoteCard, startRemote, useRemotes } from './RemoteCards';
import { SavedReview } from './SavedReview';
import { ConnectedFolders, connect, useWorkspace } from './ConnectedFolders';
import './trace-start.css';
import './projects.css';

type UnityResult = NonNullable<Awaited<ReturnType<typeof unityReview>>>;

function UnityDetails({result}: {result: UnityResult}) {
  return <section className="review-scope" aria-label="Unity references">
    <h2>Unity script references</h2>
    <p>{result.scripts} C# files · {result.inspected} scenes and prefabs read · {result.matched} references matched to local scripts</p>
    <p>Checks serialized script links in text files up to 16 MiB. External packages may supply unresolved scripts. Gameplay was not tested.</p>
    {Object.entries({'Empty script references':result.empty,'Unresolved in selected folder':result.external,'Skipped files':result.skipped}).map(([label, paths]) =>
      paths.length ? <details key={label}><summary>{label} ({paths.length})</summary>
        {paths.map(path => <div key={path}><code>{path}</code></div>)}
      </details> : <p key={label}>{label} · 0</p>)}
  </section>;
}

function UnityPicker() {
  const input=useRef<HTMLInputElement>(null);
  const [result,setResult]=useState<UnityResult>();
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef<AbortController | null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  return <>
    <button type="button" disabled={busy} onClick={()=>input.current?.click()}>Check Unity scenes and prefabs</button>
    <input hidden style={{display:'none'}} aria-label="Unity Assets folder" ref={input} type="file" multiple {...{webkitdirectory:''}} onChange={async e=>{
      const files=Array.from(e.currentTarget.files ?? []);
      e.currentTarget.value='';
      if (!files.length) return;
      const job=active.current=new AbortController();
      setBusy(true);
      setResult(undefined);
      setMessage('Reading Unity files…');
      try {
        const next=await unityReview(files,job.signal);
        if (job.signal.aborted) return;
        setResult(next);
        setMessage(next ? 'Unity check finished.' : 'No Unity files detected. Choose the Assets folder containing scenes or prefabs.');
      } catch {
        if (!job.signal.aborted) setMessage('Could not read Unity files. Choose the Assets folder again.');
      } finally { if (!job.signal.aborted) setBusy(false); }
    }}/>
    <small role="status">{message || 'Choose your Unity Assets folder. Files stay on this device.'}</small>
    {result && <UnityDetails result={result}/>}
  </>;
}

function Inventory() {
  const [data, setData] = useState<Awaited<ReturnType<typeof inspectFiles>>>();
  const [status, setStatus] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function scan(files: File[]) {
    active.current?.abort();
    const job = (active.current = new AbortController());
    setData(undefined);
    setStatus('Reading project files…');
    try {
      const result = await inspectFiles(files, job.signal);
      if (!job.signal.aborted) {
        setData(result);
        setStatus('');
      }
    } catch {
      if (!job.signal.aborted)
        setStatus('Could not read this folder. Select it again.');
    }
  }
  return (
    <>
      <div className="scan-box" data-scan={data ? 'inventory' : status.startsWith('Reading') ? 'loading' : status ? 'problem' : 'idle'}>
        <svg viewBox="0 0 128 94" aria-hidden="true" width="120" height="90">
          <path
            d="M14 19Q14 13 20 13H48L59 24H105Q112 24 112 30V77H14Z"
            fill="currentColor"
            opacity=".35"
          />
          <rect
            x="25"
            y="20"
            width="76"
            height="53"
            rx="4"
            fill="var(--surface)"
            stroke="currentColor"
            transform="rotate(-7 63 46)"
          />
          <path
            d="M10 38Q9 32 16 32H110Q118 32 116 41L110 76Q109 82 102 82H22Q15 82 14 75Z"
            fill="currentColor"
          />
          <path
            d="M50 48L41 57L50 66M76 48L85 57L76 66M67 45L59 69"
            stroke="var(--surface)"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
        <h2>{data?.folder || 'Scan a local folder'}</h2>
        <p>Find languages, frameworks and test files on this device. For Unity, select Assets to check scene and prefab script references, including untracked files.</p>
        <input
          id="local-files"
          className="sr-only"
          type="file"
          multiple
          {...{ webkitdirectory: '' }}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (files.length) void scan(files);
          }}
        />
        <label htmlFor="local-files">
          {data ? 'Scan another folder' : 'Select folder'}
        </label>
        <small>No upload or command execution</small>
        <div role="status">{status}</div>
      </div>
      {data && (
        <div className="inventory">
          {data.unity && <UnityDetails result={data.unity}/>}
          <h2>Technology inventory</h2>
          <p>
            {data.count} files included · {data.skipped.length} files skipped
            during content inspection
          </p>
          {Object.entries(data.stack).map(([tech, paths]) => (
            <details key={tech}>
              <summary>{tech}</summary>
              {paths.map((path) => (
                <code key={path}>{path}</code>
              ))}
            </details>
          ))}
          {!Object.keys(data.stack).length && (
            <p>No supported technology markers found.</p>
          )}
          <details>
            <summary><DisclosureIcon name="list"/>Test files and scripts ({data.suites.length})</summary>
            {data.suites.map((s) => (
              <code key={s}>{s}</code>
            ))}
          </details>
          <p>{data.scope}</p>
          <a
            download="technology-inventory.json"
            href={
              'data:application/json;charset=utf-8,' +
              encodeURIComponent(JSON.stringify(data, null, 2))
            }
          >
            Download inventory
          </a>
        </div>
      )}
    </>
  );
}

import { ExaminationReport, examine, exams } from './ExaminationReport';
import type { ExaminationListItem } from '../../contracts/examination';
export function ChooseProject({forTrace=false}:{forTrace?:boolean}) {
  const chosenTab = useRef(false);
  const current = () =>
    new URLSearchParams(location.search).get('examination') || '';
  const [id, setId] = useState(current);
  const [history, setHistory] = useState<ExaminationListItem[]>();
  const [receipt, setReceipt] = useState('');
  const workspace = useWorkspace();
  const remotes = useRemotes();
  const [keep, setKeep] = useState(true);
  const [connected, setConnected] = useState(0);
  const open = (next: string, message = '') => {
    setReceipt(message);
    window.history.pushState(
      null,
      '',
      next ? '?examination=' + encodeURIComponent(next) : '?projects',
    );
    setId(next);
    refreshShortcut();
    document.getElementById('main')?.scrollIntoView?.();
    setLocked(false);
  };
  useEffect(() => {
    const pop = () => {
      setReceipt('');
      setId(current());
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    if (id) return;
    const controller = new AbortController();
    request<ExaminationListItem[]>(exams, { signal: controller.signal })
      .then((rows) => {
        if (!Array.isArray(rows) || controller.signal.aborted) return;
        setHistory(rows);
        const running = rows.find(row => row.status === 'running');
        if (running) rememberRun('examination', running.examination_id);
        if (!chosenTab.current) setTab((previous) =>
          previous === 'Scan folder' ? 'Analyze' : previous,
        );
      })
      .catch(() => {
        /* Older local servers only expose saved health reviews. */
      });
    return () => controller.abort();
  }, [id]);
  const [tab, setTab] = useState(forTrace ? 'Project setup' : 'Scan folder');
  const [locked, setLocked] = useState(false);
  const [saved, setSaved] = useState<HealthListItem[]>([]);
  const [error, setError] = useState(false);
  const reviewId = new URLSearchParams(location.search).get('review');
  useEffect(() => {
    const controller = new AbortController();
    request<HealthListItem[]>('/api/health-reviews', {
      signal: controller.signal,
    })
      .then((list) => {
        if (!Array.isArray(list) || controller.signal.aborted) return;
        const running = list.find(row => row.status === 'running');
        if (running) rememberRun('review', running.review_id);
        setSaved(
          list.filter(
            (r) =>
              typeof r.project === 'string' && ( /^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(r.project) ||
              /^(?:[A-Za-z]:[\\/]|\/)/.test(r.project)),
          ),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  const [all, setAll] = useState(false);
  const [page, setPage] = useState(0);
  const [direction, setDirection] = useState('next');
  const hidden = useHiddenHistory();
  const rows = [
    ...(history ?? []).map((r) => ({
      id: r.examination_id,
      folder: r.folder,
      name: r.project,
      date: r.started_at,
      state: r.verdict || r.status,
      kind: 'examination',
      status: r.status,
    })),
    ...saved.map((r) => ({
      id: r.review_id,
      folder: r.project,
      name: r.project.split(/[\\/]/).pop(),
      date: r.started_at,
      state: r.verdict || r.status,
      kind: 'review',
      status: r.status,
    })),
  ].filter(r=>!hidden.has('?'+r.kind+'='+r.id)).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const seen = new Set<string>();
  const latest = rows
    .filter((r) => {
      if (
        !r.folder ||
        seen.has(r.folder) ||
        r.status === 'error' ||
        r.status === 'stopped' ||
        /^(?:\/tmp\/|[a-z]:[\\/]users[\\/][^\\/]+[\\/]appdata[\\/]local[\\/]temp[\\/])/i.test(
          r.folder,
        )
      )
        return false;
      seen.add(r.folder);
      return true;
    })
    .slice(0, 3);
  const visible = all ? rows.slice(page * 5, page * 5 + 5) : latest;
  if (reviewId) return <SavedReview id={reviewId} />;
  if (id)
    return (
      <div className="project-hub">
        <button className="report-back" onClick={() => open('')}>
          ← All projects
        </button>
        <ExaminationReport receipt={receipt} key={id} id={id} open={open} />
      </div>
    );
  return (
    <div className="project-hub">
      <ProjectTitle forTrace={forTrace}/>
      <div className="hub-layout">
        <section className="hub-main">
          <div className="hub-tabs" role="group" aria-label="Project source">
            {[
              ...(history ? ['Analyze'] : []),
              'Scan folder',
              'Project setup',
              'GitHub',
            ].map((name) => (
              <button
                key={name}
                aria-pressed={tab === name}
                disabled={locked}
                onClick={() => {
                  chosenTab.current=true;
                  setTab(name);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="source-pane" hidden={tab !== 'Scan folder'}>
            <Inventory />
          </div>
          {tab === 'Analyze' && (
            <div className="hub-content">
              <h2>What should Mtool check?</h2>
              <p>Source checks read files without running code. Website checks open a browser.</p>
              <ProjectSetup
                key={'analyze' + connected}
                onLock={setLocked}
                onRemote={async (target, pages) => { remotes.add(await startRemote(target, pages)); setConnected((n) => n + 1); }}
                onFolder={async (path) => { if (keep) { await connect(path); setConnected((n) => n + 1); } else open(await examine(path)); }}
              />
              <label className="connected-keep">
                <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                <span>Recheck folders after big changes
                <small>5 new files, 10 changes in total, or a change to dependencies, configuration or a database schema.</small></span>
              </label>
              <details className="unity-options"><summary>Unity assets</summary><UnityPicker/></details>
              <ConnectedFolders {...workspace} open={(next, problem) => { open(next); if (problem) window.history.replaceState(null, '', '?examination=' + encodeURIComponent(next) + '#finding-' + encodeURIComponent(problem)); }}>
                {remotes.items.length > 0 && remotes.items.map((item, i) => <RemoteCard key={item.kind + item.id} item={item} unfold={i === 0} again={async (x) => remotes.add(await startRemote({ kind: x.kind, value: x.target }))} />)}
              </ConnectedFolders>
            </div>
          )}
          {tab === 'Project setup' ? (
            <div className="hub-content">
              <ProjectSetup onLock={setLocked} />
            </div>
          ) : tab === 'GitHub' ? (
            <div className="hub-content">
              <RepositorySetup />
            </div>
          ) : null}
        </section>
        <Robot task={tab} />
        <aside className="previous-reviews">
          <div className="recent-heading">
            <h2>{all ? 'Report history' : 'Recent reports'}</h2>
            {rows.length > latest.length && (
              <button
                onClick={() => {
                  setAll(!all);
                  setPage(0);
                }}
              >
                {all ? 'Recent' : 'All reports'}
              </button>
            )}
          </div>
          <div className="recent-grid" data-direction={direction} key={String(all)+page}>
          {visible.map((r) => (
            <button
              key={r.kind + r.id}
              className="compact-report"
              title={r.folder}
              disabled={locked}
              onClick={() =>
                r.kind === 'examination'
                  ? open(r.id)
                  : location.assign('?review=' + encodeURIComponent(r.id))
              }
            >
              <strong>{r.name}</strong>
              <span aria-hidden="true">↗</span>
              <small>
                {r.state.replaceAll('_', ' ')} ·{' '}
                {new Date(r.date).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </small>
            </button>
          ))}
          </div>
          {!visible.length && (
            <p>{error ? 'Reports unavailable.' : 'No recent projects.'}</p>
          )}
          {all && rows.length > 5 && (
            <div className="compact-pager">
              <button disabled={!page} onClick={() => { setDirection('previous'); setPage(page - 1); }}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 5l-7 7 7 7"/></svg>Previous
                </button>
              <small>
                {page + 1} / {Math.ceil(rows.length / 5)}
              </small>
              <button
                disabled={(page + 1) * 5 >= rows.length}
                onClick={() => { setDirection('next'); setPage(page + 1); }}
              >
                  Next<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 5l7 7-7 7"/></svg>
                </button>
            </div>
          )}
          <div className="hub-site">
            <a href="?activity">View or clear history →</a>
          </div>
        </aside>
        <nav aria-label="Quick actions" className="quick-actions">
          <a href="?site">
            <svg aria-hidden="true" viewBox="0 0 84 72">
              <rect x="8" y="9" width="61" height="46" rx="8"/>
              <path d="M8 21h61M15 15h2m5 0h2M19 31h18m-18 8h11"/>
              <g><circle cx="54" cy="43" r="14"/><path d="M64 53l10 10m-26-20 4 4 8-9"/></g>
            </svg>
            <span><strong>Test steps on a website</strong>Run a login, a search or a checkout as a visitor.</span>
          </a>
          <a href="?site#live-watch">
            <svg aria-hidden="true" viewBox="0 0 84 72">
              <rect x="8" y="10" width="68" height="48" rx="10"/>
              <path d="M32 64h20m-10-6v6"/>
              <path className="pulse-line" d="M15 36h12l7-14 9 25 7-17 5 6h14"/>
            </svg>
            <span><strong>Live watch</strong>Follow events from a local page.</span>
          </a>
          <a href="?recipes">
            <svg aria-hidden="true" viewBox="0 0 84 72">
              <rect x="16" y="12" width="43" height="50" rx="7" transform="rotate(-10 38 37)"/>
              <g><rect x="24" y="7" width="43" height="51" rx="7"/>
              <path d="M33 18h24M33 26h16M38 35l12 7-12 7z"/></g>
            </svg>
            <span><strong>Replay saved checks</strong>Review recipes and their evidence.</span>
          </a>
        </nav>
      </div>
    </div>
  );
}

