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

export function ProjectSetup({
  onLock,
  onFolder,
}: {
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
  const [path, setPath] = useState('');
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
  async function browse(folder = '') {
    const data = await request<FolderList>(
      '/api/folders' + (folder ? '?path=' + encodeURIComponent(folder) : ''),
    );
    setList(data);
    setPath(data.path);
  }
  useEffect(() => {
    alive.current = true;
    void run(() => browse());
    void request<KnownProject[]>('/api/projects')
      .then((items) =>
        setRecent(items.filter((item) => item.name !== 'Demo shop')),
      )
      .catch(() => setRecent([]));
    return () => {
      alive.current = false;
    };
  }, []);
  async function inspect(folder: string) {
    if (onFolder) return onFolder(folder);
    const result = await post<ProjectInspection>('/api/projects/inspect', {
      folder,
    });
    setInfo(result);
    setPath(result.folder);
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
  return (
    <div className="setup-flow">
      <fieldset disabled={busy}>
        <legend>{info ? 'Selected folder' : 'Choose a project'}</legend>
        {!info ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => inspect(path.trim()));
              }}
            >
              <label>
                Project folder
                <input
                  required
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                />
              </label>
              <button disabled={!path.trim()}>
                {onFolder ? 'Analyze folder' : 'Inspect folder'}
              </button>
              <button
                type="button"
                onClick={() => run(() => browse(path.trim()))}
              >
                Browse
              </button>
            </form>
            {recent.length > 0 && (
              <details>
                <summary>Recent projects</summary>
                {recent.map((p) => (
                  <button
                    key={p.project_id}
                    onClick={() => run(() => inspect(p.folder))}
                  >
                    {p.folder}
                    {p.current ? ' (active)' : ''}
                  </button>
                ))}
              </details>
            )}
            {list && (
              <>
                <p>{list.path}</p>
                {list.parent && (
                  <button onClick={() => run(() => browse(list.parent!))}>
                    Up one folder
                  </button>
                )}
                <div className="setup-folders">
                  {list.folders.map((f) => (
                    <div key={f.path}>
                      <button onClick={() => run(() => inspect(f.path))}>
                        {f.name}
                      </button>
                      <button
                        aria-label={'Browse inside ' + f.name}
                        onClick={() => run(() => browse(f.path))}
                      >
                        Browse →
                      </button>
                    </div>
                  ))}
                </div>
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
          : busy
            ? 'Loading…'
            : setup?.status === 'running'
              ? 'Setting up…'
              : ''}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
