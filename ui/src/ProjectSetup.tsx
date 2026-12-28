import { FileScope } from './FileScopePanel';
import { DisclosureIcon } from './DisclosureIcon';
import { ReviewStream, useReview } from './ReviewStream';
import { repository } from './RepositorySetup';
import { targetOf, type Target } from './target';
import { Command } from './LocalTools';
import { ProjectLive } from './ProjectLive';
import { Companion } from './Companion';
import { FolderReview } from './FolderReview';
import { useEffect, useRef, useState } from 'react';
import type {
  FolderList,
  KnownProject,
  ProjectInspection,
  Setup,
} from '../../contracts/setup';
import { request } from './api';

const post = <T,>(path: string, data: unknown) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
const pause = () => new Promise((resolve) => setTimeout(resolve, 500));

export function broadFolder(path: string) {
  return (
    /^(?:[a-z]:)?[\\/]+$/i.test(path) ||
    /(?:^|[\\/])(?:desktop|downloads|documents|users|home|onedrive)[\\/]*$/i.test(
      path,
    ) ||
    /[\\/](?:users|home)[\\/][^\\/]+[\\/]*$/i.test(path)
  );
}
export function ProjectSetup({
  initialFolder,
  onLock,
  onFolder,
  onRemote,
}: {
  /** Starts the check of a repository or website. Without it only folders and repositories are accepted. */
  onRemote?: (target: Extract<Target, { kind: 'github' | 'website' }>, pages: number) => Promise<void>;
  initialFolder?: string;
  onFolder?: (path: string) => Promise<void>;
  onLock?: (locked: boolean) => void;
}) {
  useEffect(() => {
    onLock?.(
      busy ||
        (!!id &&
          (!setup || setup.status === 'running' || setup.status === 'waiting')),
    );
  });
  const [list, setList] = useState<FolderList>();
  const [recent, setRecent] = useState<KnownProject[]>([]);
  const [page, setPage] = useState(0);
  const [direction, setDirection] = useState('next');
  const [filter, setFilter] = useState('');
  const folders =
    list?.folders.filter((f) =>
      f.name.toLowerCase().includes(filter.trim().toLowerCase()),
    ) ?? [];
  const [path, setPath] = useState(initialFolder ?? '');
  const [repositoryReport, setRepositoryReport] = useState('');
  const stream = useReview(repositoryReport, true);
  const target = targetOf(path);
  const remoteInput = onRemote ? target.kind !== 'folder' : /^https?:\/\//i.test(path.trim());
  const [allowed, allow] = useState(false);
  const [pages, setPages] = useState('10');
  async function checkInput() {
    if (onRemote && target.kind === 'invalid') throw Error(target.message);
    if (onRemote && (target.kind === 'github' || target.kind === 'website')) return onRemote(target, Number(pages));
    if (!remoteInput) return inspect(path.trim());
    const name = repository(path);
    if (!name) throw Error('Use a GitHub repository URL such as https://github.com/owner/repo.');
    setRepositoryReport('');
    const response = await post<{review_id:string}>('/api/health-reviews', {
      repository: 'https://github.com/' + name, allow_runs: false,
    });
    if (typeof response.review_id !== 'string' || !/^[\w-]+$/.test(response.review_id)) throw Error('Invalid report identifier');
    setRepositoryReport(response.review_id);
  }
  const [guard, setGuard] = useState(false);
  const [info, setInfo] = useState<ProjectInspection>();
  const [setup, setSetup] = useState<Setup>();
  const [id, setId] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [switching, setSwitching] = useState(false);
  const alive = useRef(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function browse(folder = '', confirm = false) {
    const data = await request<FolderList>(
      '/api/folders' + (folder ? '?path=' + encodeURIComponent(folder) : ''),
    );
    if (
      typeof data?.path !== 'string' ||
      !Array.isArray(data.folders) ||
      data.folders.some(
        (f) => typeof f?.name !== 'string' || typeof f?.path !== 'string',
      )
    )
      throw Error('Cannot read the folder list.');
    if (
      confirm &&
      onFolder &&
      !broadFolder(data.path) &&
      !broadFolder(folder) &&
      data.folders.filter((f) => f.is_project).length < 2
    )
      return onFolder(folder);
    setPage(0);
    setFilter('');
    setList(data);
    setGuard(confirm);
    setPath(onFolder && !folder ? '' : data.path);
  }
  useEffect(() => {
    alive.current = true;
    if (!onFolder || initialFolder) void run(() => browse(initialFolder));
    void request<KnownProject[]>('/api/projects')
      .then((items) =>
        setRecent(items.filter((item) => item.name !== 'Demo shop')),
      )
      .catch(() => setRecent([]));
    return () => {
      alive.current = false;
    };
  }, []);
  const [inspecting,setInspecting]=useState(false);
  async function inspect(folder: string) {
    if (onFolder) return browse(folder, true);
    setInspecting(true);
    try {
      const result = await post<ProjectInspection>('/api/projects/inspect', {folder});
      setInfo(result);
      setPath(result.folder);
    } finally {
      setInspecting(false);
    }
  }
  async function read(key: string) {
    const result = await request<Setup>(
      '/api/setups/' + encodeURIComponent(key),
    );
    setSetup(result);
  }
  useEffect(() => {
    if (!id || busy || error || setup?.status !== 'running') return;
    const timer = setTimeout(() => void run(() => read(id)), 750);
    return () => clearTimeout(timer);
  }, [setup, busy, id, error]);
  async function respond(value: string) {
    await post('/api/setups/' + encodeURIComponent(id) + '/answer', {
      question_id: setup?.question?.question_id,
      answer: value,
    });
    setAnswer('');
    setSetup(undefined);
    await read(id);
  }
  async function open() {
    const target = await post<{ project_id: string }>('/api/projects/open', {
      folder: info!.folder,
    });
    setSwitching(true);
    for (let i = 0; i < 20; i++) {
      await pause();
      if (!alive.current) return;
      try {
        const current = await request<{ project_id: string }>('/api/project', {
          cache: 'no-store',
          signal: AbortSignal.timeout(1500),
        });
        if (current.project_id === target.project_id) {
          location.reload();
          return;
        }
      } catch {
        /* The local server restarts during a switch. */
      }
    }
    setSwitching(false);
    throw new Error(
      'Could not confirm the new project. Reload to check the active folder.',
    );
  }
  const q = setup?.question;
  const nested = (
    info as
      | (ProjectInspection & {
          projects?: { path: string; folder: string; problem: string | null }[];
        })
      | undefined
  )?.projects;

  return (
    <div className="setup-flow">
      <fieldset disabled={busy || stream.active}>
        <legend className={onFolder ? 'sr-only' : undefined}>
          {info ? 'Selected folder' : 'Choose a project'}
        </legend>
        {!info ? (
          <>
            <form
              className="folder-action"
              id={onRemote ? 'check-target' : undefined}
              onSubmit={(e) => {
                e.preventDefault();
                void run(checkInput);
              }}
            >
              <label>
                {onRemote ? 'Folder, GitHub link or website' : 'Project folder'}
                <input
                  required
                  autoCapitalize="none" autoComplete="off" spellCheck={false}
                  placeholder={onRemote ? 'C:\\Projects\\my-app, github.com/owner/repo or example.com' : 'Paste a folder path'}
                  value={path}
                  onChange={(e) => {
                    setPath(e.target.value); setRepositoryReport(''); setError(''); allow(false);
                    setList(undefined);
                    setGuard(false);
                  }}
                />
              </label>
              <button className="primary" disabled={!path.trim()}>
                {onRemote && target.kind === 'website' ? 'Check website' : remoteInput ? 'Check repository' : onRemote ? 'Check folder' : onFolder ? 'Analyze folder' : 'Inspect folder'}
              </button>
              <button
                type="button"
                disabled={remoteInput} aria-expanded={!!list}
                onClick={() =>
                  list ? setList(undefined) : run(() => browse(path.trim()))
                }
              >
                {list ? 'Close browser' : 'Browse'}
              </button>
            </form>
            {!(onRemote && target.kind === 'website') && <FileScope remote={!!remoteInput}/>}
            {inspecting && <div role="status" className="inspection-flow">
              <DisclosureIcon name="folder"/><strong>Inspecting folder</strong>
              <span aria-hidden="true"/><DisclosureIcon name="setup"/>Checking project setup
            </div>}
            {onRemote && target.kind === 'website' && <div className="website-permission">
              <label><input type="checkbox" required checked={allowed} onChange={(e) => allow(e.target.checked)} form="check-target" />I own this site or have permission to test it</label>
              <label className="website-pages">Open at most
                <select value={pages} onChange={(e) => setPages(e.target.value)}>{['1', '10', '25', '50'].map((n) => <option key={n} value={n}>{n} {n === '1' ? 'page' : 'pages'}</option>)}</select>
              </label>
              <a href="?site">Test steps such as a login instead</a>
            </div>}
            {(onRemote ? target.kind === 'github' : remoteInput) && <p>This GitHub repository will be downloaded for a source review without running its code.</p>}
            {repositoryReport && <ReviewStream key={repositoryReport} review={stream} id={repositoryReport} inline />}
            {onFolder &&
              !initialFolder &&
              !remoteInput && path.trim() &&
              !broadFolder(path.trim()) &&
              !guard && (
                <>
                  <Companion key={path.trim()} folder={path.trim()} />
                  <ProjectLive key={'live:' + path.trim()} folder={path.trim()} />
                  <Command key={'command:' + path.trim()} folder={path.trim()} />
                </>
              )}
            {recent.length > 0 && (
              <details>
                <summary><DisclosureIcon name="folder"/>Recent projects</summary>
                {recent.map((p) => (
                  <button
                    key={p.project_id}
                    onClick={() =>
                      run(() =>
                        onFolder ? browse(p.folder) : inspect(p.folder),
                      )
                    }
                  >
                    {p.folder}
                    {p.current ? ' (active)' : ''}
                  </button>
                ))}
              </details>
            )}
            {list && (
              <>
                {guard && onFolder && (
                  <div className="scope-warning" role="status">
                    <strong>Choose a project inside this folder</strong>
                    <p>
                      Scanning everything here can mix unrelated projects and
                      take longer. Open a folder to go deeper, or select Analyze
                      next to a project.
                    </p>
                    <button onClick={() => run(() => onFolder(list.path))}>
                      Analyze this entire folder anyway
                    </button>
                  </div>
                )}
                <div className="breadcrumb">
                  <code>{list.path}</code>
                  {list.parent && (
                    <button onClick={() => run(() => browse(list.parent!))}>
                      ↑ Up
                    </button>
                  )}
                </div>
                {list.folders.length > 5 && (
                  <input
                    type="search"
                    aria-label="Filter folders"
                    placeholder="Find a folder"
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setPage(0);
                    }}
                  />
                )}
                <div className="setup-folders" data-direction={direction} data-paged={folders.length > 5} key={page}>
                  {folders.slice(page * 5, page * 5 + 5).map((f) => (
                    <div key={f.path}>
                      <button
                        className="folder-entry"
                        onClick={() =>
                          run(() =>
                            onFolder ? browse(f.path) : inspect(f.path),
                          )
                        }
                      >
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.7"
                          aria-hidden="true"
                        >
                          <path d="M3 7V5q0-1 1-1h6l2 3h8q1 0 1 1v11H3zM3 10h18" />
                        </svg>
                        <span>{f.name}</span>
                        {f.is_project && <small>Project</small>}
                      </button>
                      <button
                        aria-label={
                          (onFolder ? 'Analyze ' : 'Browse inside ') + f.name
                        }
                        onClick={() =>
                          run(() =>
                            onFolder ? inspect(f.path) : browse(f.path),
                          )
                        }
                      >
                        {onFolder ? 'Analyze →' : 'Browse →'}
                      </button>
                    </div>
                  ))}
                </div>
                {!folders.length && <p>No folders found.</p>}
                {folders.length > 5 && (
                  <div className="compact-pager">
                    <button
                      disabled={page === 0}
                      onClick={() => { setDirection('previous'); setPage(page - 1); }}
                    >
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 5l-7 7 7 7"/></svg>Previous
                </button>
                    <small aria-live="polite">
                      {page + 1} / {Math.ceil(folders.length / 5)}
                      <span aria-hidden="true" className="page-track">
                        <i style={{transform: 'translateX(' + (300 * page / Math.max(1,Math.ceil(folders.length / 5)-1)) + '%)'}} />
                      </span>
                    </small>
                    <button
                      disabled={(page + 1) * 5 >= folders.length}
                      onClick={() => { setDirection('next'); setPage(page + 1); }}
                    >
                  Next<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 5l7 7-7 7"/></svg>
                </button>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <strong>{info.folder}</strong>
            {!id && (
              <>
                {info.notes.map((n, i) => (
                  <p key={i}>{n}</p>
                ))}
                {!info.ready && !info.commands ? (
                  <>
                    {nested?.length ? (
                      <div>
                        <h2>Projects in this folder</h2>
                        {nested.map((child) => (
                          <div key={child.folder}>
                            <button
                              onClick={() => run(() => inspect(child.folder))}
                            >
                              {child.path}
                            </button>
                            {child.problem && <p>{child.problem}</p>}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <FolderReview key={info.folder} folder={info.folder} />
                    <h2>Live checks</h2>
                    <p>
                      For a running web app, check pages and test user flows at
                      its local address.
                    </p>
                    <a href="?site">Check a running website</a>
                    <details>
                      <summary>
                        Why automatic database tracing is unavailable
                      </summary>
                      <p>{info.problem}</p>
                    </details>
                  </>
                ) : (
                  info.problem && <p role="status">{info.problem}</p>
                )}
                {info.disabled.length > 0 && (
                  <p>Disabled during setup · {info.disabled.join(', ')}</p>
                )}
                {!info.ready && info.commands && (
                  <>
                    <p>
                      Only continue with a trusted project. You’ll review these
                      commands before they run.
                    </p>
                    <pre>{info.commands.join('\n')}</pre>
                    <button
                      onClick={() =>
                        run(async () => {
                          const result = await post<{ setup_id: string }>(
                            '/api/setups',
                            { folder: info.folder },
                          );
                          setId(result.setup_id);
                          await read(result.setup_id);
                        })
                      }
                    >
                      Review setup
                    </button>
                  </>
                )}
              </>
            )}
            {setup?.log.map((item, i) => (
              <p key={i}>
                <b>{item.from === 'user' ? 'You' : 'Mtool'}</b> {item.text}
              </p>
            ))}
            {setup?.status === 'waiting' && q && (
              <div>
                <strong>{q.text}</strong>
                {q.kind === 'yes_no' ? (
                  <div>
                    <button onClick={() => run(() => respond('yes'))}>
                      Yes
                    </button>
                    <button onClick={() => run(() => respond('no'))}>No</button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(() => respond(answer));
                    }}
                  >
                    <input
                      aria-label={q.text}
                      value={answer}
                      placeholder={q.fallback}
                      onChange={(e) => setAnswer(e.target.value)}
                    />
                    <button>Answer</button>
                  </form>
                )}
              </div>
            )}
            {id && error && (
              <button onClick={() => run(() => read(id))}>Refresh setup</button>
            )}
            {id && (!setup || ['running', 'waiting'].includes(setup.status)) ? (
              <button
                onClick={() =>
                  run(async () => {
                    await post(
                      '/api/setups/' + encodeURIComponent(id) + '/stop',
                      {},
                    );
                    await read(id);
                  })
                }
              >
                Stop setup
              </button>
            ) : (
              <>
                {setup?.status === 'stopped' && <p>Setup stopped.</p>}
                {setup?.error && <p role="alert">{setup.error}</p>}
                {setup?.manifest && <p>{setup.manifest}</p>}
                {(info.ready || setup?.status === 'finished') && (
                  <button className="primary" onClick={() => run(open)}>
                    Open project
                  </button>
                )}
                <button
                  onClick={() => {
                    setInfo(undefined);
                    setSetup(undefined);
                    setError('');
                    setId('');
                    setAnswer('');
                  }}
                >
                  Choose another folder
                </button>
              </>
            )}
          </>
        )}
      </fieldset>
      <div role="status">
        {switching
          ? 'Switching projects…'
          : inspecting ? '' : busy
            ? remoteInput ? 'Requesting repository review…' : 'Loading…'
            : setup?.status === 'running'
              ? 'Setting up…'
              : ''}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

