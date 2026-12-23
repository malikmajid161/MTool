import { afterEach, it, vi, expect } from 'vitest';
import { startWatch, type Change } from '../src/watch';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function fixture(wrong = false) {
  vi.useFakeTimers();
  let emit!: (changes: Change[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'FileSystemObserver',
    class {
      constructor(cb: typeof emit) {
        emit = cb;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  const bytes = new TextEncoder().encode('{"name":"Shop","source":["src"]}');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
  const folder = {
    name: 'shop',
    getFileHandle: async () => ({ getFile: async () => ({ arrayBuffer: async () => bytes.buffer }) }),
  } as unknown as FileSystemDirectoryHandle;
  let running = true;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return Response.json({ check_id: 'new' });
    if (url === '/api/project') return Response.json({ name: 'Shop', builds: [{ id: 'current' }] });
    if (url === '/api/checks') return Response.json([{ check_id: 'old' }]);
    return Response.json({
      check_id: url.split('/').at(-1),
      manifest_sha256: wrong ? 'mismatch' : hash,
      build: 'current',
      status: running ? 'running' : 'finished',
      summary: 'Checked',
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const updates = vi.fn();
  const start = () => startWatch(folder, 'Shop', 'current', updates);
  const change = (path: string) => emit([{ type: 'modified', relativePathComponents: path.split('/') }]);
  const posts = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'POST');
  return {
    start,
    posts,
    change,
    disconnect,
    finish: () => {
      running = false;
    },
    updates,
  };
}

it('coalesces source changes, queues saves while busy and stops cleanly', async () => {
  const t = await fixture();
  const stop = await t.start();
  for (const path of [
    'src/.env',
    'src/node_modules/x.js',
    'mtool-output/report.json',
    '.git/index',
    'dist/x.js',
  ])
    t.change(path);
  await vi.advanceTimersByTimeAsync(3000);
  expect(t.posts()).toHaveLength(0);
  t.change('src/a.ts');
  t.change('src/b.ts');
  await vi.advanceTimersByTimeAsync(1800);
  await vi.waitFor(()=>expect(t.posts()).toHaveLength(1));
  expect(t.posts()[0][0]).toBe('/api/checks');
  expect(JSON.parse(String(t.posts()[0][1]?.body))).toEqual({ build: 'current' });
  t.change('src/c.ts');
  await vi.advanceTimersByTimeAsync(3000);
  expect(t.posts()).toHaveLength(1);
  t.finish();
  await vi.advanceTimersByTimeAsync(4500);
  await vi.waitFor(()=>expect(t.posts()).toHaveLength(2));
  t.change('src/d.ts');
  stop();
  await vi.advanceTimersByTimeAsync(3500);
  expect(t.posts()).toHaveLength(2);
  expect(t.disconnect).toHaveBeenCalled();
});
it('rejects mismatched projects and stops if the manifest changes', async () => {
  const wrong = await fixture(true);
  await expect(wrong.start()).rejects.toThrow(/manifest/i);
  expect(wrong.posts()).toHaveLength(0);
  const t = await fixture();
  await t.start();
  t.change('src/index.js');
  t.change('mtool.manifest.json');
  await vi.advanceTimersByTimeAsync(4000);
  expect(t.posts()).toHaveLength(0);
  expect(t.disconnect).toHaveBeenCalled();
});
