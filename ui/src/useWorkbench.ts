import { bundledShop } from './bundled';
import { rememberRun, refreshShortcut } from './RunReturn';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Check, CheckListItem, ProgressEvent, Project } from '../../contracts/evidence';
import { ApiFailure, request } from './api';

const currentId = () => new URLSearchParams(window.location.search).get('check');

export function useWorkbench(onNavigate: () => void) {
  const [project, setProject] = useState<Project | null>(null);
  const [history, setHistory] = useState<CheckListItem[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [build, setBuild] = useState('');
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [issue, setIssue] = useState<ApiFailure | null>(null);
  const [conflictId, setConflictId] = useState<string | null>(null);
  const [events, setEvents] = useState<ProgressEvent[]>([]);
  const [streamIssue, setStreamIssue] = useState(false);
  const [connection, setConnection] = useState(0);
  const generation = useRef(0);

  const refreshHistory = useCallback(async () => {
    const list = await request<CheckListItem[]>('/api/checks');
    setHistory(list);
    return list;
  }, []);

  const openCheck = useCallback(async (id: string, updateUrl = true) => {
    const token = ++generation.current;
    setLoading(true); setIssue(null); onNavigate(); setConflictId(null); setEvents([]); setStreamIssue(false); setCheck(null);
    if (updateUrl) {
      window.history.pushState(null, '', `?check=${encodeURIComponent(id)}`);
      refreshShortcut();
    }
    try {
      const result = await request<Check>(`/api/checks/${encodeURIComponent(id)}`);
      if (token === generation.current) { setCheck(result); setBuild(result.build); }
    } catch (error) { if (token === generation.current) setIssue(toFailure(error)); }
    finally { if (token === generation.current) setLoading(false); }
  }, [onNavigate]);

  const initialize = useCallback(async () => {
    const token = ++generation.current;
    setLoading(true); setIssue(null);
    try {
      const [nextProject, list] = await Promise.all([request<Project>('/api/project'), request<CheckListItem[]>('/api/checks')]);
      if (token !== generation.current) return;
      setHistory(list);
      setProject(nextProject); setBuild(previous => previous || nextProject.builds[0]?.id || '');
      if (bundledShop(nextProject)) {
        if (currentId()) window.history.replaceState(null, '', '?trace');
        setHistory([]); setCheck(null); setLoading(false);
        return;
      }
      const id = currentId();
      if (id) {
        await openCheck(id, false);
      } else { setCheck(null); setLoading(false); }
    } catch (error) { if (token === generation.current) { setIssue(toFailure(error)); setLoading(false); } }
  }, [openCheck]);

  useEffect(() => { void initialize(); }, [initialize]);
  useEffect(() => {
    const onPop = () => { const id = currentId(); if (id === (check?.check_id ?? null)) return; if (id) void openCheck(id, false); else void initialize(); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [openCheck, initialize, check?.check_id]);

  const selectedCheckId = check?.check_id;
  const runningId = check?.status === 'running' ? check.check_id : history.find(item => item.status === 'running')?.check_id;
  const checkId = runningId;
  const checkStatus = runningId ? 'running' : undefined;
  useEffect(() => {
    if (!checkId || checkStatus !== 'running') return;
    rememberRun('check', checkId);
    let active = true;
    const seen = new Set<string>();
    const source = new EventSource(`/api/checks/${encodeURIComponent(checkId)}/events`);
    const refresh = async () => {
      try {
        const result = await request<Check>(`/api/checks/${encodeURIComponent(checkId)}`);
        if (active) {
          if (selectedCheckId === checkId) setCheck(result);
          await refreshHistory();
          setIssue(null);
          setStreamIssue(false);
        }
      } catch (error) { if (active) { setIssue(toFailure(error)); setStreamIssue(true); } }
    };
    source.onmessage = event => {
      let next: ProgressEvent;
      try { next = JSON.parse(event.data) as ProgressEvent; } catch { setStreamIssue(true); return; }
      const key = `${next.at}-${next.run_id}-${next.step}`;
      setStreamIssue(false);
      if (!seen.has(key) && selectedCheckId === checkId) {
        seen.add(key);
        setEvents(previous => previous.some(item => `${item.at}-${item.run_id}-${item.step}` === key) ? previous : [...previous, next]);
      }
      if (next.type === 'done') { source.close(); void refresh(); }
    };
    source.onerror = () => { if (active) { setStreamIssue(true); void refresh(); } };
    return () => { active = false; source.close(); };
  }, [checkId, checkStatus, selectedCheckId, connection, refreshHistory]);

  async function startCheck() {
    setStarting(true); setIssue(null); setConflictId(null);
    try {
      const result = await request<{ check_id: string }>('/api/checks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ build, project_id: project?.project_id }) });
      await openCheck(result.check_id);
      await refreshHistory();
    } catch (error) {
      const failure = toFailure(error);
      setIssue(failure);
      if (failure.status === 409 && failure.checkId) {
        setConflictId(failure.checkId);
      } else if (failure.status === 409) {
        try { const list = await refreshHistory(); setConflictId(list.find(item => item.status === 'running')?.check_id ?? null); }
        catch { /* Keep the original backend conflict message visible. */ }
      }
    } finally { setStarting(false); }
  }

  const running = check?.status === 'running' || history.some(item => item.status === 'running');
  const activeStep = events.at(-1)?.step;
  const retryProgress = () => setConnection(value => value + 1);
  const reloadHistory = () => { void refreshHistory().catch(error => setIssue(toFailure(error))); };
  return {
    project, history, check, build, setBuild, loading, starting, issue,
    conflictId, events, streamIssue, runningId, selectedCheckId, running,
    activeStep, openCheck, initialize, startCheck, retryProgress, reloadHistory,
  };
}

function toFailure(error: unknown) { return error instanceof ApiFailure ? error : new ApiFailure(error instanceof Error ? error.message : 'The request could not finish. Retry the check.'); }
