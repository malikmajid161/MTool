import { useEffect, useRef, useState } from 'react';
import type { HealthListItem } from '../../contracts/health';
import { request } from './api';
import { inspectFiles } from './inspectFiles';
import { ProjectSetup } from './ProjectSetup';
import { RepositorySetup } from './RepositorySetup';
import { FolderReview } from './FolderReview';
import './trace-start.css';
import './projects.css';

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
      <div className="scan-box">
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
        <p>Find languages, frameworks and test files on this device.</p>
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
            <summary>Test files and scripts ({data.suites.length})</summary>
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

export function ChooseProject() {
  const [tab, setTab] = useState('Scan folder');
  const [locked, setLocked] = useState(false);
  const [saved, setSaved] = useState<HealthListItem[]>([]);
  const [error, setError] = useState(false);
  const [folder, setFolder] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    request<HealthListItem[]>('/api/health-reviews', {
      signal: controller.signal,
    })
      .then((list) => {
        const seen = new Set<string>();
        setSaved(
          list
            .filter((r) => {
              if (
                !/^(?:[A-Za-z]:[\\/]|\/)/.test(r.project) ||
                seen.has(r.project)
              )
                return false;
              seen.add(r.project);
              return true;
            })
            .slice(0, 6),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  return (
    <div className="project-hub">
      <header>
        <span className="eyebrow">Projects</span>
        <h1>Project workspace</h1>
      </header>
      <div className="hub-layout">
        <section className="hub-main">
          <div className="hub-tabs" role="group" aria-label="Project source">
            {['Scan folder', 'Project setup', 'GitHub'].map((name) => (
              <button
                key={name}
                aria-pressed={!folder && tab === name}
                disabled={locked}
                onClick={() => {
                  setFolder('');
                  setTab(name);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div hidden={!!folder || tab !== 'Scan folder'}>
            <Inventory />
          </div>
          {folder ? (
            <div className="hub-content">
              <strong>{folder}</strong>
              <FolderReview key={folder} folder={folder} />
            </div>
          ) : tab === 'Project setup' ? (
            <div className="hub-content">
              <ProjectSetup onLock={setLocked} />
            </div>
          ) : tab === 'GitHub' ? (
            <div className="hub-content">
              <RepositorySetup />
            </div>
          ) : null}
        </section>
        <aside>
          <h2>Saved reviews</h2>
          {saved.map((r) => (
            <button
              className="review-row"
              disabled={locked}
              key={r.review_id}
              aria-pressed={folder === r.project}
              onClick={() => {
                setFolder(r.project);
                window.scrollTo({ top: 0 });
              }}
            >
              <strong>{r.project.split(/[\\/]/).pop()}</strong>
              <span>{r.project}</span>
              <small>{new Date(r.started_at).toLocaleString()}</small>
            </button>
          ))}
          {!saved.length && (
            <p>
              {error
                ? 'The review service is unavailable.'
                : 'No local folder reviews yet.'}
            </p>
          )}
          <div className="hub-site">
            <h2>App already running?</h2>
            <p>Check pages, links and user flows.</p>
            <a href="?site">Check a website →</a>
          </div>
        </aside>
      </div>
    </div>
  );
}
