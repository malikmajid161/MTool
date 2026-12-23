import type { Check, Project } from '../../contracts/evidence';
import { ApiFailure, post, request } from './api';

export type Change = { type: string; relativePathComponents: string[]; relativePathMovedFrom?: string[] };
export type Update = { message: string; check?: Check; stopped?: boolean };
type Observer = {
  observe: (dir: FileSystemDirectoryHandle, opts: { recursive: boolean }) => Promise<void>;
  disconnect: () => void;
};
declare global {
  interface Window {
    FileSystemObserver?: new (callback: (changes: Change[]) => void) => Observer;
    showDirectoryPicker?: (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>;
  }
}

const manifest = 'mtool.manifest.json';
const ignored = new Set([
  'node_modules',
  'mtool-output',
  'mtool-recipes',
  'dist',
  'build',
  'coverage',
  'target',
  'out',
  '__pycache__',
]);
const safeId = (id: string) => typeof id === 'string' && /^[\w-]+$/.test(id);

async function fingerprint(dir: FileSystemDirectoryHandle) {
  const file = await (await dir.getFileHandle(manifest)).getFile();
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}

export async function startWatch(
  dir: FileSystemDirectoryHandle,
  project: string,
  build: string,
  notify: (v: Update) => void,
) {
  if (!window.FileSystemObserver)
    throw Error('File watching requires a browser with FileSystemObserver support.');
  const hash = await fingerprint(dir).catch(() => {
    throw Error('Choose the project root containing mtool.manifest.json.');
  });
  const list = await request<{ check_id: string }[]>('/api/checks');
  if (!safeId(list?.[0]?.check_id))
    throw Error('Run a manual check first so Mtool can match the project manifest.');
  const previous = await request<Check>('/api/checks/' + list[0].check_id);
  if (hash !== previous.manifest_sha256)
    throw Error(
      'The manifest differs from the last trace. Confirm the project and run one manual check first.',
    );
  let stopped = false,
    executing = false,
    pending = false;
  let timer: ReturnType<typeof setTimeout>;
  let runId = '';
  const observer = new window.FileSystemObserver((changes) => {
    if (stopped) return;
    for (const record of changes) {
      if (['errored', 'unknown'].includes(record.type) || !record.relativePathComponents.length) {
        stop('Folder access changed. Check permissions and restart the watch.');
        return;
      }
      for (const parts of [record.relativePathComponents, record.relativePathMovedFrom]) {
        if (!parts?.length) continue;
        if (parts.join('/') === manifest) {
          stop('Project manifest changed. Run a manual check before restarting.');
          return;
        }
        if (
          parts.some((part) => part.startsWith('.') || ignored.has(part)) ||
          !/[.](?:[cm]?[jt]sx?|vue|svelte|css|scss|html?|sql|json|graphql|py|go|rs|java|rb|php|cs|yml|yaml)$/i.test(
            parts.at(-1)!,
          )
        )
          continue;
        pending = true;
        notify({
          message:
            executing || runId
              ? 'Changes queued for the next trace.'
              : 'Change detected. Waiting for edits to settle…',
        });
        if (!executing && !runId) schedule(1200);
      }
    }
  });
  function stop(reason?: string) {
    stopped = true;
    clearTimeout(timer);
    observer.disconnect();
    if (reason) notify({ message: reason, stopped: true });
  }
  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(tick, delay);
  }
  async function tick() {
    if (executing || stopped) return;
    executing = true;
    try {
      if (!runId && pending) {
        pending = false;
        const [active, currentHash] = await Promise.all([request<Project>('/api/project'), fingerprint(dir)]);
        if (stopped) return;
        if (hash !== currentHash || active.name !== project || !active.builds.some((b) => b.id === build))
          throw Error('Active project or build changed.');
        if (pending) return;
        const created = await post<{ check_id: string }>('/api/checks', { build });
        if (stopped) return;
        if (!safeId(created.check_id)) throw Error('Invalid trace ID.');
        runId = created.check_id;
        notify({ message: 'Trace started. Watching for further edits.' });
      }
      if (runId) {
        const check = await request<Check>('/api/checks/' + runId);
        if (stopped) return;
        if (check.manifest_sha256 !== hash || check.build !== build || check.check_id !== runId)
          throw Error('Trace does not match the selected manifest and build.');
        if (!['running', 'finished', 'error'].includes(check.status) || typeof check.summary !== 'string')
          throw Error('Invalid trace response.');
        if (check.status !== 'running') runId = '';
        notify({
          message: pending
            ? 'Changes queued for the next trace.'
            : runId
              ? 'Trace running…'
              : 'Watching for changes.',
          check,
        });
      }
    } catch (error) {
      if (stopped) return;
      if (!runId && error instanceof ApiFailure && error.status === 409) {
        pending = true;
        notify({ message: 'Another job is running. Changes queued.' });
      } else stop('Watch stopped. ' + (error as Error).message);
    } finally {
      executing = false;
      if (!stopped && (runId || pending)) schedule(runId ? 1500 : 2000);
    }
  }
  try {
    await observer.observe(dir, { recursive: true });
  } catch {
    stop();
    throw Error('Could not watch this directory. Check read access.');
  }
  return () => stop();
}
