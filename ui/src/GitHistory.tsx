import { DisclosureIcon } from './DisclosureIcon';
import { useState } from 'react';
import { post } from './api';
type Change = { commit: string; author: string; date: string; summary: string };
type Hit = Omit<Change, 'summary'> & {
  file: string;
  kind: string;
  masked: string;
};
type Scan = { note: string; secrets: Hit[] };
type Trace = {
  note: string;
  check: string[];
  result: null | (Change & { last_good: string | null; looked: number });
};
const strings = (...values: unknown[]) =>
  values.every((v) => typeof v === 'string');
function identified(c: Omit<Change, 'summary'>) {
  return (
    c &&
    strings(c.author, c.date, c.commit) &&
    /^[a-f0-9]{4,64}$/i.test(c.commit)
  );
}
function safe(s: string) {
  return /(?:bearer\s|(?:password|token|secret|key)\s*[:=]|(?:ghp_|gsk_|sk-|AKIA)[\w-]{10,})/i.test(
    s,
  )
    ? '[Sensitive text hidden]'
    : s;
}
export function LastChange({ change: c }: { change: Change }) {
  if (!identified(c) || typeof c.summary !== 'string') return null;
  return (
    <p>
      <small>
        Last changed in {c.commit} by {safe(c.author)} on {safe(c.date)} —{' '}
        {safe(c.summary)}
      </small>
    </p>
  );
}
function useHistory<T>(load: () => Promise<T>) {
  const [busy, setBusy] = useState(false),
    [data, setData] = useState<T>(),
    [failed, setFailed] = useState(false);
  async function run() {
    setBusy(true);
    setData(undefined);
    setFailed(false);
    try {
      setData(await load());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return { busy, data, failed, run };
}
export function HistoryScan({ folder }: { folder: string }) {
  const { busy, data, failed, run } = useHistory(async () => {
    const s = await post<Scan>('/api/secrets', { folder, max_commits: 300 });
    if (
      typeof s.note !== 'string' ||
      !Array.isArray(s.secrets) ||
      !s.secrets.every(
        (h) => identified(h) && strings(h.kind, h.file, h.masked),
      )
    )
      throw Error();
    return s;
  });
  return (
    <details className="local-tool">
      <summary><DisclosureIcon name="shield"/>Secrets in Git history</summary>
      <p>
        Check up to 300 recent commits for credentials, including ones deleted
        later.
      </p>
      <button type="button" disabled={busy} onClick={run}>
        {busy ? 'Scanning…' : 'Scan Git history'}
      </button>
      {failed && (
        <p role="alert">
          Could not read Git history. Check the repository and try again.
        </p>
      )}
      {data && (
        <>
          <p role="status">{safe(data.note)}</p>
          {data.secrets.map((h, i) => (
            <div className="tool-row" data-kind="write" key={i}>
              <strong>{safe(h.kind)}</strong> ·{' '}
              <code>
                {/^.{3}… \(\d+ chars\)$/u.test(h.masked)
                  ? h.masked
                  : '[hidden]'}
              </code>
              <p>
                {safe(h.file)} · {h.commit} · {safe(h.author)} · {safe(h.date)}
              </p>
              Rotate this credential and revoke the old one.
            </div>
          ))}
        </>
      )}
    </details>
  );
}
export function TraceCheck({ folder }: { folder: string }) {
  const { busy, data, failed, run } = useHistory(async () => {
    const t = await post<Trace>('/api/bisect', { folder, max_commits: 12 });
    const r = t.result;
    if (
      typeof t.note !== 'string' ||
      !Array.isArray(t.check) ||
      !strings(...t.check) ||
      (r !== null &&
        (!identified(r) ||
          typeof r.summary !== 'string' ||
          !Number.isInteger(r.looked) ||
          (r.last_good !== null && !/^[a-f0-9]{4,64}$/i.test(r.last_good))))
    )
      throw Error();
    return t;
  });
  const r = data?.result;
  return (
    <div className="local-tool">
      <p>
        Run the project’s default check on up to 12 recent commits in a copy.
        Only run trusted code. This may take several minutes.
      </p>
      <button type="button" disabled={busy} onClick={run}>
        {busy ? 'Checking commits…' : 'Find when this started failing'}
      </button>
      {failed && (
        <p role="alert">
          Could not trace this check. Check Git history, installed tools and
          other active jobs before retrying.
        </p>
      )}
      {data && (
        <p role="status">
          <code>{safe(data.check.join(' '))}</code> · {safe(data.note)}
        </p>
      )}
      {r && (
        <>
          <p>
            {r.looked} commits checked ·{' '}
            {r.last_good
              ? 'Last passing commit ' + r.last_good
              : 'No passing commit found'}
          </p>
          <p>
            {r.last_good ? 'First failing commit' : 'Oldest failure checked'}{' '}
            <code>{r.commit}</code> · {safe(r.author)} · {safe(r.date)}
          </p>
          <p>{safe(r.summary)}</p>
        </>
      )}
    </div>
  );
}
