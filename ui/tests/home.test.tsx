import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Home } from '../src/Site';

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
  render(<Home />);
  expect(screen.getByRole('link', { name: 'Check a website' })).toHaveAttribute('href', '?site');
  expect(screen.getByRole('link', { name: 'Trace a failure' })).toHaveAttribute('href', '?trace');
  expect(await screen.findByRole('link', { name: 'https://shop.test/' })).toHaveAttribute(
    'href',
    '?site=abc',
  );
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
  render(<Home />);
  await screen.findByText('https://shop.test/');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } });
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
  render(<Home />);
  fireEvent.click(screen.getByRole('button', { name: 'Local traces' }));
  expect(await screen.findByRole('link', { name: 'fixed' })).toHaveAttribute('href', '?check=sample');
});
