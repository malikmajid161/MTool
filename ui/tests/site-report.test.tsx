import { it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EventStream } from './setup';
import { Site } from '../src/Site';
import { SiteForm } from '../src/SiteForm';

const page = {
  page_id: 'p1',
  url: 'https://example.org',
  title: 'Example',
  status: 200,
  error: null,
  screenshots: {
    desktop: '/api/site-checks/abc/screenshots/p1-desktop',
    mobile: 'https://outside.test/image',
  },
  metrics: { requests: 10, bytes: 1200, load_ms: 321 },
};
const finding = {
  id: 'f1',
  severity: 'problem',
  category: 'broken_link',
  page_ids: ['p1'],
  title: 'Broken link',
  impact: 'Visitors cannot continue',
  fix: 'Update the URL',
  occurrences: 1,
  evidence: [{ page_id: 'p1', text: '<script>sample</script>' }],
};
const report = {
  schema_version: 1,
  site_check_id: 'abc',
  url: page.url,
  status: 'finished',
  summary: 'Checked',
  error: null,
  counts: { pages: 2, problems: 1, warnings: 1, notes: 0 },
  limits: ['Only public pages'],
  flows: [],
  pages: [page, { ...page, page_id: 'p2', url: page.url + '/next' }],
  findings: [
    finding,
    {
      ...finding,
      id: 'f2',
      category: 'speed',
      severity: 'warning',
      title: 'Slow load',
      page_ids: ['p2'],
      evidence: [],
    },
  ],
};

it('combines filters and keeps evidence inert and limits visible', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(report));
  render(<Site id="abc" />);
  await screen.findByText('Checked');
  expect(screen.getByText(/<script>/)).toBeVisible();
  expect(screen.getByText('Slow load')).toBeVisible();
  const select = (name: string, value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
  select('Severity', 'problem');
  expect(screen.queryByText('Slow load')).toBeNull();
  select('Category', 'speed');
  expect(screen.getByText(/No findings match/)).toBeVisible();
  select('Category', 'broken_link');
  select('Page', 'p2');
  expect(screen.queryByText('Broken link')).toBeNull();
  select('Page', 'p1');
  expect(screen.getByText('Broken link')).toBeVisible();
  expect(screen.getByText('321')).toBeVisible();
  expect(screen.getAllByRole('img')).toHaveLength(1);
  expect(screen.getByText('Only public pages')).toBeVisible();
});

it('refreshes on new pages and completion, without fetching per link', async () => {
  const running = { ...report, status: 'running', pages: [], findings: [], summary: 'Checking' };
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(running))
    .mockResolvedValueOnce(Response.json({ ...running, pages: [page] }))
    .mockResolvedValueOnce(Response.json(report));
  render(<Site id="abc" />);
  await screen.findByText('Checking');
  const stream = EventStream.instances[0];
  const send = (type: string) =>
    act(() =>
      stream.onmessage?.({
        data: JSON.stringify({ type, pages_done: 1, pages_found: 2, step: 'Checking link' }),
      }),
    );
  send('progress');
  expect(await screen.findByRole('button', { name: page.url })).toBeVisible();
  send('progress');
  expect(screen.getByRole('status')).toHaveTextContent('1 done · 2 found');
  expect(fetcher).toHaveBeenCalledTimes(2);
  send('done');
  await screen.findByText('Checked');
  expect(stream.close).toHaveBeenCalled();
});

it('polls after a stream disconnect', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ...report, status: 'running', summary: 'Running' }))
    .mockResolvedValueOnce(Response.json(report));
  render(<Site id="abc" />);
  await screen.findByText('Running');
  act(() => EventStream.instances[0].onerror?.());
  await waitFor(() => expect(screen.getByText('Checked')).toBeVisible(), { timeout: 4000 });
});

it('caps the editor at ten flows and fifty steps per flow', () => {
  render(<SiteForm busy={false} start={vi.fn()} />);
  const add = screen.getByText('Add flow');
  fireEvent.click(add);
  const step = screen.getByText('Add step');
  for (let i = 1; i < 50; i++) fireEvent.click(step);
  expect(step).toBeDisabled();
  for (let i = 1; i < 10; i++) fireEvent.click(add);
  expect(add).toBeDisabled();
}, 15000);
it('clears all report filters with one action', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(report));
  render(<Site id="abc" />);
  await screen.findByText('Checked');
  fireEvent.change(screen.getByRole('combobox', { name: 'Page' }), { target: { value: 'p1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(screen.getByText('Slow load')).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Page' })).toHaveValue('');
});

it('opens page evidence directly from a finished report and returns to all results', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(report));
  render(<Site id="abc" />);
  fireEvent.click(await screen.findByRole('button', { name: /example.org\/next/ }));
  expect(screen.getByRole('combobox', { name: 'Page' })).toHaveValue('p2');
  expect(screen.getByText('Slow load')).toBeVisible();
  expect(screen.queryByText('Broken link')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All checked pages' }));
  expect(screen.getByText('Broken link')).toBeVisible();
});
it('offers a fresh check on a saved report without reusing previous consent', async()=>{
 const api=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json(report))
 render(<Site id="abc"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Run fresh check'}))
 expect(screen.getByLabelText(/I own this site/)).not.toBeChecked()
 expect(api.mock.calls.some(([,init])=>init?.method==='POST')).toBe(false)
})
it('offers a single gallery link and places issues above captured pages',async()=>{
 vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json(report))
 const view=render(<Site id="abc"/>)
 const link=await screen.findByRole('link',{name:'View all pages'})
 expect(link.getAttribute('href')).toBe('?site=abc&view=all')
 view.unmount()
 history.replaceState({},'', '?site=abc&view=all')
 try {
   render(<Site id="abc"/>)
   expect(await screen.findAllByAltText('Desktop screenshot')).toHaveLength(2)
   expect(screen.getByText('Broken link').compareDocumentPosition(screen.getAllByAltText('Desktop screenshot')[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
 } finally {history.replaceState({},'', '/')}
})
