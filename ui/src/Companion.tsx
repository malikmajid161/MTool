import { DisclosureIcon } from './DisclosureIcon';
import { ContextGraph } from './ContextGraph';
import { Cleanup } from './Cleanup';
import { useState } from 'react';
import type { Survey } from '../../contracts/examination';
import { request } from './api';
import './companion.css';

const quantity = (n: number, word: string) =>
  n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's');
const count = (n: unknown) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const str = (s: unknown) => typeof s === 'string';
function valid(s: Survey) {
  return (
    s?.totals &&
    [s.totals.files, s.totals.lines, s.totals.folders, s.totals.bytes].every(
      count,
    ) &&
    Array.isArray(s.languages) &&
    s.languages.every(
      (l) =>
        str(l?.name) &&
        count(l.lines) &&
        count(l.files) &&
        count(l.share) &&
        l.share <= 100,
    ) &&
    Array.isArray(s.frameworks) &&
    s.frameworks.every((f) => str(f?.name) && str(f.kind) && str(f.where)) &&
    Array.isArray(s.structure) &&
    s.structure.every((f) => str(f?.path) && str(f.role) && count(f.files)) &&
    Array.isArray(s.duplicates) &&
    s.duplicates.every(
      (d) =>
        Array.isArray(d?.files) &&
        d.files.length >= 2 &&
        d.files.every(str) &&
        count(d.bytes),
    ) &&
    Array.isArray(s.extra) &&
    s.extra.every((f) => str(f?.file) && str(f.why) && count(f.bytes)) &&
    Array.isArray(s.unreferenced) &&
    s.unreferenced.every((f) => str(f?.file) && str(f.why)) &&
    (s.git === null ||
      (count(s.git?.uncommitted) &&
        (s.git.branch === null || str(s.git.branch)) &&
        (s.git.last_commit === null || str(s.git.last_commit))))
  );
}
const colors = [
  '#366bd4',
  '#128778',
  '#9d62c2',
  '#c07722',
  '#52718e',
  '#c65177',
];
const size = (n: number) =>
  n < 1024
    ? n + ' B'
    : n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : (n / 1048576).toFixed(1) + ' MB';
export function Companion({
  folder,
  survey,
}: {
  folder: string;
  survey?: Survey;
}) {
  const [live, setLive] = useState<Survey>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const s = live ?? (survey && valid(survey) ? survey : undefined);
  async function read() {
    setBusy(true);
    setError('');
    try {
      const result = await request<Survey>('/api/survey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder }),
      });
      if (!valid(result)) throw Error('Invalid survey');
      setLive(result);
    } catch {
      setError(
        'Could not read the project map. Check the folder and try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="companion"
      id="companion"
      aria-label="Project companion"
    >
      <header>
        <div>
          <h2>Project companion</h2>
          <small>
            {live
              ? 'Current folder snapshot'
              : s
                ? 'Saved with this report'
                : 'Explore the folder without running code.'}
          </small>
        </div>
        <button disabled={busy} onClick={read}>
          {busy ? 'Reading folder…' : s ? 'Refresh map' : 'Open companion'}
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {s && <MapView data={s} />}
      {s && <ContextGraph key={"context-" + folder} folder={folder} />}
      {s && <Cleanup key={folder} folder={folder} />}
    </section>
  );
}
function MapView({ data: s }: { data: Survey }) {
  const [query, filter] = useState('');
  const match = (path: string) =>
    path.toLowerCase().includes(query.trim().toLowerCase());
  const groups = s.duplicates.filter((group) => group.files.some(match));
  const extra = s.extra.filter((f) => match(f.file));
  const unused = s.unreferenced.filter((f) => match(f.file));
  const git = s.git;
  const commit = git?.last_commit?.match(/^[a-f\d]{7,40}\b/i)?.[0];
  return (
    <>
      <p className="map-total">
        {quantity(s.totals.files, 'file')} ·{' '}
        {quantity(s.totals.folders, 'folder')} ·{' '}
        {quantity(s.totals.lines, 'line')} · {size(s.totals.bytes)}
      </p>
      {/* Legacy reports stopped at 8,001 files without a truncation flag. */}
      {(s.truncated === true || (s.truncated == null && s.totals.files === 8001)) && (
        <p className="map-limit">
          This map reached the survey limit. Some folders may be missing.
          Choose a smaller folder to check it separately.
        </p>
      )}
      <div className="lang-bar" aria-hidden="true">
        {s.languages.map((l, i) => (
          <span
            key={l.name}
            style={{ flex: l.lines, background: colors[i % colors.length] }}
          />
        ))}
      </div>
      <ul className="lang-key">
        {s.languages.map((l, i) => (
          <li key={l.name}>
            <i style={{ background: colors[i % colors.length] }} />
            <strong>{l.name}</strong> {l.share}%{' '}
            <small>
              {quantity(l.files, 'file')} · {quantity(l.lines, 'line')}
            </small>
          </li>
        ))}
      </ul>
      {!s.languages.length && <p>No languages detected.</p>}
      <div className="map-tools">
        {s.frameworks.map((f, i) => (
          <details key={i}>
            <summary>{f.name}</summary>
            <small>
              {f.kind} · {f.where}
            </small>
          </details>
        ))}
      </div>
      <div className="map-git">
        <strong>Git</strong>
        {git ? (
          <>
            <code>{git.branch || 'No branch'}</code>
            <span>{git.uncommitted} uncommitted</span>
            {commit && (
              <span>
                Latest commit <code>{commit}</code>
              </span>
            )}
          </>
        ) : (
          <span>No repository information</span>
        )}
      </div>
      <details className="map-layout">
        <summary><DisclosureIcon name="folder"/>Folder layout ({s.structure.length})</summary>
        {s.structure.map((d) => (
          <div key={d.path}>
            <code>{d.path}/</code>
            <span>{d.role}</span>
            <small>{quantity(d.files, 'file')}</small>
          </div>
        ))}
        {!s.structure.length && <p>No top-level folders reported.</p>}
      </details>
      <div className="map-search">
        <h3>File review</h3>
        <input
          type="search"
          aria-label="Filter paths"
          placeholder="Filter paths"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </div>
      <p>
        Matching content and missing references are clues. Check how files are
        used before removing anything.
      </p>
      <div className="map-files" key={query.trim() ? 'filtered' : 'all'}>
        <details open={query.trim() ? true : undefined}>
          <summary>
            <span>Identical files</span>
            <b>{quantity(groups.length, 'group')}</b>
          </summary>
          {groups.map((g, i) => (
            <div key={i}>
              <strong>
                {g.files.length} files are identical · {size(g.bytes)} each
              </strong>
              {g.files.map((file) => (
                <code key={file}>{file}</code>
              ))}
            </div>
          ))}
          {!groups.length && <p>No matching groups.</p>}
        </details>
        {(
          [
            ['Possible clutter', extra],
            ['Possibly unused', unused],
          ] as const
        ).map(([label, rows]) => (
          <details key={label} open={query.trim() ? true : undefined}>
            <summary>
              <span>{label}</span>
              <b>{quantity(rows.length, 'file')}</b>
            </summary>
            {rows.map((f, i) => (
              <div key={i}>
                <code>{f.file}</code>
                <small>
                  {f.why}
                  {'bytes' in f && typeof f.bytes === 'number'
                    ? ' · ' + size(f.bytes)
                    : ''}
                </small>
              </div>
            ))}
            {!rows.length && <p>No matching paths.</p>}
          </details>
        ))}
      </div>
    </>
  );
}


