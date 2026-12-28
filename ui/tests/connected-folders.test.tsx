import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChooseProject } from '../src/ChooseProject';
import { ConnectedFolders, useWorkspace } from '../src/ConnectedFolders';
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const base = { folder: 'C:/shop', project: 'shop', allow_runs: false, status: 'watching', reason: '30 files added', step: null, examination_id: 'e1', summary: '1 problem', problems: 1, message: null, examinations: 2, pending: { added: 0, changed: 1, deleted: 0, files: [{ file: 'src/a.js', change: 'changed' }] } };
const step = (x: object) => ({ id: 'security', name: 'Secrets and dangerous code', why: 'Every project', status: 'done', message: 'No stored secrets', reason: null, tools: ['Mtool'], found: 0, duration_ms: 4, checked: { files: 2, names: ['src/a.js', 'src/db.js'] }, ...x });
const report = {
  examination_id: 'e1', folder: 'C:/shop', status: 'finished', sourceReceipt: { read: ['src/a.js', 'src/db.js'] },
  steps: [step({}), step({ id: 'database', name: 'Database schema and queries', message: '1 finding', found: 1 }), step({ id: 'tests', name: "The project's own tests", status: 'skipped', message: 'Needs your permission to run code of the project', checked: undefined })],
  problems: [{ id: 'p1', step: 'database', area: 'database', severity: 'problem', title: 'A value is written into the text of a query', why: 'SQL injection', fix: 'Use a parameter', repair: { verified: true }, proof: 'read', state: 'new', more_places: [], place: { file: 'src/db.js', line: 3 } }],
};
function stub() {
  let source: any; const close = vi.fn();
  vi.stubGlobal('EventSource', class { close = close; constructor(public url: string) { if (url.includes('workspace')) source = this; } });
  const sent: { url: string; body: any }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, o?: RequestInit) => { if (o?.method === 'POST') sent.push({ url, body: JSON.parse(String(o.body)) }); return Response.json(url.includes('/examinations/') ? report : url.startsWith('/api/folders') ? { path: 'C:/new', folders: [] } : o?.method === 'POST' ? base : []); }));
  return { close, sent, emit: (e: object) => act(() => source.onmessage({ data: JSON.stringify(e) })) };
}
function Panel({ open }: { open: (id: string, problem?: string) => void }) { return <ConnectedFolders {...useWorkspace()} open={open} />; }

it('shows for every check which files it covered and what it found, and opens the finding', async () => {
  const { emit, close } = stub(), open = vi.fn(), view = render(<Panel open={open} />);
  emit({ kind: 'snapshot', folders: [base] });
  const check = (await screen.findByText('Database schema and queries')).closest('details')!;
  expect(within(check).getByText('2 files, 1 finding')).toBeTruthy();
  expect(within(check).getByText('Files in this check (2)')).toBeTruthy();
  expect(within(check).getByText('src/db.js:3')).toBeTruthy();
  fireEvent.click(within(check).getByText('A value is written into the text of a query'));
  expect(open).toHaveBeenCalledWith('e1', 'p1');
  const skipped = screen.getByText("The project's own tests").closest('details')!;
  expect(within(skipped).getByText('Not run')).toBeTruthy();
  expect(within(skipped).queryByText(/file/)).toBeNull();
  emit({ kind: 'removed', folder: 'C:/shop' });
  expect(screen.queryByText('shop')).toBeNull();
  view.unmount(); expect(close).toHaveBeenCalled();
});
it('shows the step that runs now', () => {
  const { emit } = stub(); render(<Panel open={vi.fn()} />);
  emit({ kind: 'folder', state: { ...base, status: 'running', examination_id: null } });
  emit({ kind: 'step', at: '', folder: 'C:/shop', step: 'Structure — 4 files' });
  expect(screen.getByText('Structure — 4 files')).toBeTruthy();
  expect(screen.getByText('Checking now')).toBeTruthy();
});
it('never borrows progress or findings from the previous report while queued', async () => {
  const { emit } = stub(), open = vi.fn();
  render(<Panel open={open} />);
  emit({ kind: 'snapshot', folders: [base] });
  await screen.findByText('Review fixes');
  emit({ kind: 'folder', state: { ...base, status: 'queued' } });
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByText('Review fixes')).toBeNull();
  expect(screen.queryByText('Database schema and queries')).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: 'Open previous report'}));
  expect(open).toHaveBeenCalledWith('e1');
});
it('keeps the engine finding count before grouping, even without linked details', async () => {
  const { emit } = stub();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...report, status: 'running',
    steps: [step({ found: 3, message: '3 findings' })], problems: [] }));
  render(<Panel open={vi.fn()} />);
  emit({ kind: 'snapshot', folders: [{ ...base, status: 'running' }] });
  const row = (await screen.findByText('Secrets and dangerous code')).closest('details')!;
  expect(within(row).getByText('2 files, 3 findings')).toBeTruthy();
  expect(row).not.toHaveAttribute('data-tone', 'clear');
  expect(row).not.toHaveTextContent('nothing found');
});
it('does not claim a stopped report is complete or advertise its repairs', async () => {
  const { emit } = stub();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...report, status: 'stopped', sourceReceipt: undefined }));
  render(<Panel open={vi.fn()} />);
  emit({ kind: 'snapshot', folders: [{ ...base, allow_runs: true }] });
  await screen.findByText('Database schema and queries');
  expect(screen.getByText(/check stopped/i)).toBeVisible();
  expect(screen.queryByText('Files read')).toBeNull();
  expect(screen.queryByText('Review fixes')).toBeNull();
  expect(screen.queryByText(/tests and pages run too/i)).toBeNull();
});
it('retries a failed report read without requesting a new examination', async () => {
  const { emit, sent } = stub();
  vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
  render(<Panel open={vi.fn()} />);
  emit({ kind: 'snapshot', folders: [base] });
  fireEvent.click(await screen.findByRole('button', {name: 'Reload details'}));
  await screen.findByText('Database schema and queries');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(sent).toEqual([]);
});
it('runs project code only after the person allows it in so many words', async () => {
  const { emit, sent } = stub(); render(<Panel open={vi.fn()} />);
  emit({ kind: 'snapshot', folders: [base] });
  fireEvent.click(screen.getByText('Check now'));
  await waitFor(() => expect(sent.length).toBe(1));
  expect(sent[0]!.body).toEqual({ folder: 'C:/shop', allow_runs: false });
  await waitFor(() => expect(screen.getByText('Run tests too')).toBeEnabled());
  fireEvent.click(screen.getByText('Run tests too'));
  expect(sent.length).toBe(1);
  fireEvent.click(screen.getByText('Allow and check now'));
  await waitFor(() => expect(sent.length).toBe(2));
  expect(sent[1]!.body).toEqual({ folder: 'C:/shop', allow_runs: true });
});
it('says honestly whether the computer showed the sample notification, and points to tested fixes', async () => {
  const { emit, sent } = stub(), open = vi.fn(); render(<Panel open={open} />);
  emit({ kind: 'snapshot', folders: [base], notifications: false });
  const box = screen.getByLabelText('Desktop notifications') as HTMLInputElement;
  expect(box.checked).toBe(false);
  vi.mocked(fetch).mockImplementationOnce(async (_, o) => { sent.push({ url: 'n', body: JSON.parse(String(o!.body)) }); return Response.json({ on: true, shown: false, message: 'Notifications are switched off in Windows' }); });
  fireEvent.click(box);
  expect(box.checked).toBe(true); // at once, before the answer
  expect(await screen.findByText(/did not show the sample. Notifications are switched off in Windows/)).toBeTruthy();
  expect(sent.at(-1)!.body).toEqual({ on: true });
  emit({ kind: 'notifications', on: true }); expect(box.checked).toBe(true);
  fireEvent.click(await screen.findByText('Review fixes')); expect(open).toHaveBeenCalledWith('e1');
});
it('choosing a folder connects it, without running its code', async () => {
  const { sent } = stub(); render(<ChooseProject />);
  fireEvent.change(await screen.findByPlaceholderText('Paste a folder path'), { target: { value: 'C:/new' } });
  fireEvent.click(screen.getByText('Analyze folder'));
  await waitFor(() => expect(sent).toEqual([{ url: '/api/workspace', body: { folder: 'C:/new', allow_runs: false } }]));
});
