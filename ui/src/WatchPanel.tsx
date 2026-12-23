import { useEffect, useRef, useState } from 'react';
import { startWatch } from './watch';
import type { Check } from '../../contracts/evidence';

export function WatchPanel({
  project,
  build,
  enabled,
  active,
  setActive,
  refresh,
}: {
  project: string;
  build: string;
  enabled: boolean;
  active: boolean;
  setActive: (active: boolean) => void;
  refresh: () => void;
}) {
  const [message, setMessage] = useState('');
  const [latest, setLatest] = useState<Check>();
  const [folder, setFolder] = useState('');
  const stop = useRef<(() => void) | undefined>(undefined);
  const alive = useRef(true);
  const supported = !!window.showDirectoryPicker && !!window.FileSystemObserver;
  useEffect(() => {
    alive.current = true;
    const end = () => {
      stop.current?.();
      stop.current = undefined;
      setActive(false);
      setMessage('Watch stopped.');
    };
    window.addEventListener('pagehide', end);
    return () => {
      alive.current = false;
      stop.current?.();
      window.removeEventListener('pagehide', end);
      setActive(false);
    };
  }, [setActive]);
  async function start() {
    if (!enabled || active || !window.showDirectoryPicker) return;
    setActive(true);
    setFolder('');
    setLatest(undefined);
    setMessage('Choose the root of the active project.');
    try {
      const dir = await window.showDirectoryPicker({ mode: 'read' });
      if (!alive.current) return;
      setFolder(dir.name);
      setMessage('Checking the project manifest…');
      const disconnect = await startWatch(dir, project, build, (update) => {
        if (!alive.current) return;
        setMessage(update.message);
        if (update.check) {
          setLatest(update.check);
          if (update.check.status !== 'running') refresh();
        }
        if (update.stopped) {
          stop.current = undefined;
          setActive(false);
        }
      });
      if (!alive.current) {
        disconnect();
        return;
      }
      stop.current = disconnect;
      setMessage('Watching for changes.');
    } catch (e) {
      if (!alive.current) return;
      setActive(false);
      setMessage(
        e instanceof DOMException ? 'Folder access cancelled or unavailable.' : (e as Error).message,
      );
    }
  }
  return (
    <section className="watch-panel" aria-label="Automatic checks">
      <div>
        <h2>Check on save</h2>
        <p>
          Watch source files for {project}. Edits run the selected build automatically. Fixes always require
          approval.
        </p>
        {!supported ? (
          <p>Open this page in a desktop browser with folder observation support, such as Edge.</p>
        ) : (
          <p>
            Keep this tab open. Choose the same folder the server runs. Matching manifests cannot distinguish
            identical copies.
          </p>
        )}
        <div role="status">
          {message && (
            <p>
              {active && folder ? (
                <b>
                  {folder} · {build} ·{' '}
                </b>
              ) : null}
              {message}
            </p>
          )}
          {latest && (
            <a target="_blank" rel="noopener" href={'?check=' + latest.check_id}>
              {latest.summary} · Open trace ↗
            </a>
          )}
        </div>
      </div>
      {supported &&
        (active ? (
          <button
            disabled={!stop.current}
            onClick={() => {
              stop.current?.();
              stop.current = undefined;
              setActive(false);
              setMessage('Watch stopped. Any trace already started will finish.');
            }}
          >
            Stop watching
          </button>
        ) : (
          <button disabled={!enabled} onClick={start}>
            Watch changes
          </button>
        ))}
    </section>
  );
}
