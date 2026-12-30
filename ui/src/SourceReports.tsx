import { useEffect, useState } from 'react';
import type { ExaminationListItem } from '../../contracts/examination';
import type { HealthListItem } from '../../contracts/health';
import { request } from './api';
import './sources.css';

export type SavedReport = {
  kind: 'Folder' | 'GitHub';
  id: string;
  name: string;
  target: string;
  at: string;
  href: string;
  status: string;
  summary: string;
};

export function useReports(revision = 0) {
  const [rows, setRows] = useState<SavedReport[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const stop = new AbortController();
    setRows(undefined);
    setError('');
    async function load(local: boolean): Promise<SavedReport[]> {
      const list = await request<(ExaminationListItem | HealthListItem)[]>(
        local ? '/api/examinations' : '/api/health-reviews', { signal: stop.signal });
      if (!Array.isArray(list)) throw Error();
      return list.flatMap(item => {
        if (!item || typeof item !== 'object') return [];
        const id = local && 'examination_id' in item ? item.examination_id : !local && 'review_id' in item ? item.review_id : undefined;
        const target = local && 'folder' in item ? item.folder : item.project;
        if (typeof id !== 'string' || !/^[\w-]+$/.test(id) || !target || typeof target !== 'string' ||
            typeof item.project !== 'string' || !Number.isFinite(Date.parse(item.started_at)) ||
            typeof item.status !== 'string' || (!local && !/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/.test(target))) return [];
        return [{kind: local ? 'Folder' : 'GitHub', id, target, name: item.project,
          at: item.started_at, href: (local ? '?examination=' : '?review=') + id,
          status: item.status, summary: typeof item.summary === 'string' ? item.summary : ''}];
      });
    }
    Promise.allSettled([load(true), load(false)]).then(results => {
      if (stop.signal.aborted) return;
      const failed = results.flatMap((r,i) => r.status === 'rejected' ? [i ? 'GitHub' : 'folder'] : []);
      if (failed.length) {
        const offline = results.some(r=>r.status==='rejected' && r.reason?.message==='Cannot reach the Mtool backend.');
        setError((offline ? 'Cannot reach the Mtool backend for ' : 'Could not load ') + failed.join(' and ') + ' reports.');
      }
      setRows(results.flatMap(r => r.status === 'fulfilled' ? r.value : []).sort((a,b) => Date.parse(b.at)-Date.parse(a.at)));
    });
    return () => stop.abort();
  }, [revision]);
  return {rows, error};
}

export function ReportPicker({rows, selected, onPick, disabled}: {
  rows: SavedReport[]; selected: SavedReport; onPick: (value: string) => void; disabled?: boolean;
}) {
  return <label className="source-picker">Saved report
    <select value={selected.href} onChange={e => onPick(e.target.value)} disabled={disabled}>
      {rows.map(r => <option key={r.href} value={r.href}>{r.name} · {r.kind} · {new Date(r.at).toLocaleString()}</option>)}
    </select>
  </label>;
}
