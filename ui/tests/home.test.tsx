import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Landing } from '../src/Landing';

it('offers both workflows and resumes a real check by id', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json([
      {
        site_check_id: 'abc',
        url: 'https://shop.test/',
        summary: 'Checking pages',
        status: 'running',
        started_at: '2026-12-21T12:00:00Z',
        counts: { pages: 0, problems: 0, warnings: 0, notes: 0 },
      },
    ]),
  );
  render(<Landing />);
  expect(screen.getByRole('link', { name: /^Check a website/ })).toHaveAttribute(
    'href',
    '?site',
  );
  expect(screen.getByRole('link', { name: /^Trace a failure/ })).toHaveAttribute(
    'href',
    '?trace',
  );
  expect(
    await screen.findByRole('link', {
      name: /^https:\/\/shop\.test\/ Running Checking pages/,
    }),
  ).toHaveAttribute('href', '?site=abc');
});
it('searches saved reports and clears an empty search', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json([
      {
        site_check_id: 'z',
        url: 'https://shop.test/',
        status: 'finished',
        summary: 'Checked',
        started_at: '2026-12-21T12:00:00Z',
      },
    ]),
  );
  render(<Landing />);
  await screen.findByText('https://shop.test/');
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'missing' },
  });
  expect(screen.queryByText('https://shop.test/')).toBeNull();
  fireEvent.click(screen.getByText('Clear search'));
  expect(screen.getByText('https://shop.test/')).toBeVisible();
});
it('switches from website checks to local traces and opens the saved check', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) =>
    Response.json(
      path === '/api/checks'
        ? [
            {
              check_id: 'sample',
              build: 'fixed',
              summary: 'Rule held',
              status: 'finished',
              started_at: '2026-12-21T12:00:00Z',
            },
          ]
        : [],
    ),
  );
  render(<Landing />);
  fireEvent.click(screen.getByRole('button', { name: 'Local traces' }));
  expect(
    await screen.findByRole('link', { name: /^fixed Finished Rule held/ }),
  ).toHaveAttribute('href', '?check=sample');
});

it('keeps running checks visible beyond the first three and filters by status', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(
      ['finished', 'finished', 'finished', 'running'].map((status, index) => ({
        site_check_id: String(index),
        url: 'https://shop.test/' + index,
        summary: 'Shop',
        started_at: '2026-12-21T12:00:00Z',
        status,
      })),
    ),
  );
  render(<Landing />);
  expect(await screen.findByText('Running')).toBeVisible();
  expect(
    screen.getByRole('link', { name: /^https:\/\/shop\.test\/3 Running/ }),
  ).toHaveAttribute('href', '?site=3');
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'running' },
  });
  expect(screen.queryByText('https://shop.test/0')).toBeNull();
  expect(screen.getByText('https://shop.test/3')).toBeVisible();
});
it('explains the two entry points and shows the latest completed website check', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([]));
  render(<Landing />);
  expect(screen.getByRole('link', { name: 'Recent activity' })).toHaveAttribute(
    'href',
    '#activity',
  );
  expect(
    screen.getByRole('heading', { name: 'What can you check?' }),
  ).toBeVisible();
  expect(screen.queryByText(/Demo shop/)).toBeNull();
  expect(screen.getByText(/only after you approve/i)).toBeVisible();
  await screen.findByText(/Your first website report/);
});
it('links the homepage summary to the saved report with its real counts', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json([
      {
        site_check_id: 'r2',
        url: 'https://example.test',
        status: 'finished',
        started_at: '2026-12-21T12:00:00Z',
        summary: 'Inspected the shop',
        counts: { pages: 12, problems: 3, warnings: 4, notes: 0 },
      },
    ]),
  );
  render(<Landing />);
  expect(
    await screen.findByRole('link', { name: 'Open full report →' }),
  ).toHaveAttribute('href', '?site=r2');
  expect(screen.getByText('12')).toBeVisible();
});
it('explains the scope of each check and links to folders, tools and evidence', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([]));
  render(<Landing />);
  expect(
    screen.getByRole('link', { name: /^Analyze a folder/ }),
  ).toHaveAttribute('href', '?projects');
  expect(screen.getByRole('link', { name: /^Open toolbox/ })).toHaveAttribute(
    'href',
    '?tools',
  );
  expect(screen.getByText(/without running your app/i)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'How to read a report' }));
  expect(screen.getByText(/skipped or blocked/i)).toBeVisible();
  await screen.findByText(/Your first website report/);
});

it('distinguishes saved page titles on the same local port',async()=>{
  const url='http://127.0.0.1:4317/';
  vi.spyOn(globalThis,'fetch').mockImplementation(async path=>{
    const id=String(path).split('/').pop();
    return Response.json(id==='site-checks'?['one','two'].map(site_check_id=>({
      site_check_id,url,status:'finished',summary:'Finished',started_at:'2026-12-21T12:00:00Z'
    })):{site_check_id:id,pages:[{url,title:id==='one'?'Shop checkout':'Class portal'}]});
  });
  render(<Landing/>);
  expect(await screen.findByRole('link',{name:/Shop checkout/})).toHaveAttribute('href','?site=one');
  expect(screen.getByRole('link',{name:/Class portal/})).toHaveAttribute('href','?site=two');
});
it('keeps history controls together and restores checks after clearing',async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json([{
    site_check_id:'saved',url:'https://shop.test/',status:'finished',summary:'Checked',started_at:'2026-12-21T12:00:00Z'
  }]));
  render(<Landing/>);
  const search=await screen.findByRole('searchbox');
  const actions=screen.getByRole('group',{name:'Website history controls'});
  expect(actions).toContainElement(search);
  const clear=screen.getByRole('button',{name:'Clear history'});
  expect(actions).toContainElement(clear);
  fireEvent.click(clear);
  fireEvent.click(screen.getByRole('button',{name:'Confirm clear'}));
  expect(screen.queryByText('https://shop.test/')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Restore history'}));
  expect(screen.getByText('https://shop.test/')).toBeVisible();
});
