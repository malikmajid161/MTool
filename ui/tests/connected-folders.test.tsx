import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConnectedFolders } from '../src/ConnectedFolders';
afterEach(() => vi.unstubAllGlobals());
const base = { folder: 'C:/shop', project: 'shop', allow_runs: true, status: 'watching', reason: '30 files added', step: null, examination_id: 'e1', summary: '2 problems', problems: 2, message: null, examinations: 2, pending: { added: 0, changed: 1, deleted: 0, files: [{ file: 'src/a.js', change: 'changed' }] } };
function setup() {
  let source: any; const close = vi.fn(), open = vi.fn();
  vi.stubGlobal('EventSource', class { close = close; constructor(public url: string) { source = this; } });
  const fetch = vi.fn(async () => new Response(JSON.stringify(base), { status: 202 })); vi.stubGlobal('fetch', fetch);
  const view = render(<ConnectedFolders open={open} />);
  return { view, close, open, fetch, emit: (e: object) => act(() => source.onmessage({ data: JSON.stringify(e) })) };
}
it('shows live steps, the reason of a check and opens the full report', () => {
  const { emit, open, view, close } = setup();
  emit({ kind: 'snapshot', folders: [base] });
  expect(screen.getByText(/30 files added/)).toBeTruthy();
  expect(screen.getByText('src/a.js')).toBeTruthy();
  emit({ kind: 'folder', state: { ...base, status: 'running' } });
  emit({ kind: 'step', at: '2026-12-28T10:00:00Z', folder: 'C:/shop', step: 'Structure — 4 files' });
  expect(screen.getAllByText(/Structure — 4 files/).length).toBe(2);
  fireEvent.click(screen.getByText('Open live report'));
  expect(open).toHaveBeenCalledWith('e1');
  emit({ kind: 'removed', folder: 'C:/shop' });
  expect(screen.queryByText('shop')).toBeNull();
  view.unmount(); expect(close).toHaveBeenCalled();
});
it('never runs project code unless the box is ticked, and keeps the saved permission on Check now', async () => {
  const { emit, fetch } = setup();
  const sent = () => JSON.parse((fetch.mock.calls.at(-1) as any)[1].body);
  fireEvent.change(screen.getByLabelText('Folder path'), { target: { value: 'C:/new' } });
  fireEvent.click(screen.getByText('Connect folder'));
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(sent()).toEqual({ folder: 'C:/new', allow_runs: false });
  await waitFor(() => expect((screen.getByLabelText('Folder path') as HTMLInputElement).value).toBe(''));
  emit({ kind: 'snapshot', folders: [base] });
  fireEvent.click(screen.getByText('Check now'));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(sent()).toEqual({ folder: 'C:/shop', allow_runs: true });
});
