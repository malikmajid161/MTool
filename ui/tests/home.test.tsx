import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
