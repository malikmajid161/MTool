import { useEffect, useRef, useState } from 'react';
import type { WatchState } from '../../contracts/evidence';
import { request } from './api';

export function WatchPanel({
  project,
  projectId,
  build,
  enabled,
  setActive,
  refresh,
}: {
  project: string;
  projectId: string;
  build: string;
  enabled: boolean;
  setActive: (active: boolean) => void;
  refresh: () => void;
}) {
  const [state, setState] = useState<WatchState>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const latest = useRef<string | null>(null);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (saving) return;
    let closed = false;
    let timer: number;
    async function read() {
      try {
        const next = await request<WatchState>('/api/watch');
        if (closed) return;
        setState(next);
        setError('');
        setActive(next.project_id !== projectId || next.active);
        if (
          next.project_id === projectId &&
          next.last_check_id &&
          latest.current !== next.last_check_id
        ) {
          latest.current = next.last_check_id;
          refreshRef.current();
        }
      } catch (e) {
        if (!closed) setError(String(e));
      }
      if (!closed) timer = window.setTimeout(read, 3000);
    }
    void read();
    return () => {
      closed = true;
      window.clearTimeout(timer);
    };
  }, [saving, projectId, setActive]);

  const [failure, setFailure] = useState('');
  async function toggle() {
    if (!state) return;
    setSaving(true);
    setFailure('');
    try {
      const next = await request<WatchState>('/api/watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          state.active
            ? { active: false }
            : { active: true, build, project_id: projectId },
        ),
      });
      setState(next);
      setActive(next.active);
    } catch (e) {
      setFailure(String(e));
    } finally {
      setSaving(false);
    }
  }

  if (state && state.project_id !== projectId)
    return <p role="alert">Project changed. Reload before running checks.</p>;
  return (
    <section className="watch-panel" aria-label="Automatic checks">
      <div>
        <h2>Check on save</h2>
        <p>{project}</p>
        <p>
          Checks continue while the server runs, even after you close this tab.
          Fixes require approval.
        </p>
        <p role="status">
          {error || state?.message || 'Reading watch settings…'}
        </p>
        {failure && <p role="alert">{failure}</p>}
        {state?.active && (
          <p>
            Build {state.build} · Checks started {state.checks_started}
          </p>
        )}
        {state?.last_change && <p>Last change · {state.last_change.file}</p>}
        {state?.last_check_id && (
          <a href={'?check=' + encodeURIComponent(state.last_check_id)}>
            Open latest automatic check
          </a>
        )}
      </div>
      {state && (
        <button
          disabled={saving || !!error || (!state.active && !enabled)}
          onClick={toggle}
        >
          {state.active ? 'Stop watching' : 'Watch changes'}
        </button>
      )}
    </section>
  );
}
