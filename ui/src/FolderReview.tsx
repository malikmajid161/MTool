import { DisclosureIcon } from './DisclosureIcon';
import { Findings } from './ReportDetails';
import { useEffect, useState } from 'react';
import type { HealthListItem, HealthReview } from '../../contracts/health';
import { request } from './api';

export function FolderReview({ folder }: { folder: string }) {
  const [report, setReport] = useState<HealthReview>();
  const [attempt, reload] = useState(0);
  const [message, setMessage] = useState('Looking for saved reviews…');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setMessage('Looking for saved reviews…');
      setReport(undefined);
      const list = await request<HealthListItem[]>('/api/health-reviews', {
        signal,
      });
      const item = list.find((r) => r.project === folder);
      if (signal.aborted) return;
      if (!item) {
        setMessage('No saved review for this folder.');
        return;
      }
      if (!/^[\w-]+$/.test(item.review_id)) throw Error();
      const data = await request<HealthReview>(
        '/api/health-reviews/' + item.review_id,
        { signal },
      );
      if (signal.aborted) return;
      if (
        data.project !== folder ||
        !Array.isArray(data.problems) ||
        !Array.isArray(data.areas)
      )
        throw Error();
      setMessage('');
      setReport(data);
    }
    void load().catch(() => {
      if (!signal.aborted)
        setMessage(
          'Could not load the saved review. Check the local server and retry.',
        );
    });
    return () => controller.abort();
  }, [folder, attempt]);
  return (
    <div className="folder-review">
      <h2>Source review</h2>
      <p>
        Checks source files without starting the app. It does not test live
        pages or database connections.
      </p>
      <div role="status">{message}</div>
      {report && (
        <>
          <p>
            <b>{report.summary}</b>
          </p>
          {report.started_at && (
            <small>
              Saved {new Date(report.started_at).toLocaleString()} · Files may
              have changed since then.
            </small>
          )}
          {report.error && <p role="alert">{report.error}</p>}
          <Findings problems={report.problems} folder={folder} />
          <details>
            <summary><DisclosureIcon name="list"/>Checks and limitations</summary>
            {report.areas.map((area) => (
              <p key={area.area}>
                <b>
                  {area.area} · {area.status}
                </b>{' '}
                {area.message}
              </p>
            ))}
            {report.limits?.map((limit) => (
              <p key={limit}>{limit}</p>
            ))}
          </details>
          {report.status === 'finished' && (
            <a
              href={
                '/api/health-reviews/' +
                encodeURIComponent(report.review_id) +
                '/report'
              }
              download
            >
              Download report
            </a>
          )}
        </>
      )}
      <a href="?projects">Open project workspace</a>
      <button onClick={() => reload((n) => n + 1)}>Refresh report</button>
    </div>
  );
}
