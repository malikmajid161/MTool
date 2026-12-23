import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HistoryScan, TraceCheck, LastChange } from '../src/GitHistory';
afterEach(() => vi.unstubAllGlobals());
const commit = {
  commit: 'abcd123',
  author: 'Sam',
  summary: 'Update tree',
  date: '2026-12-23',
};
it('attributes the last edit', () => {
  render(<LastChange change={commit} />);
  screen.getByText(/Last changed in abcd123 by Sam/);
});
it('only shows masked hints on demand', async () => {
  const post = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        note: 'Scanned',
        secrets: ['abc… (24 chars)', 'unmasked-value'].map((masked) => ({
          ...commit,
          kind: 'Token',
          file: 'app.ts',
          masked,
        })),
      }),
    );
  vi.stubGlobal('fetch', post);
  render(<HistoryScan folder="/repo" />);
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Scan Git history'));
  await screen.findByText('abc… (24 chars)');
  expect(document.body.textContent).not.toContain('unmasked-value');
});
it('traces a check only on request', async () => {
  const post = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        check: ['npm', 'test'],
        result: { ...commit, last_good: 'abcdef1', looked: 3 },
        note: 'Done',
      }),
    );
  vi.stubGlobal('fetch', post);
  render(<TraceCheck folder="/repo" />);
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Find when this started failing'));
  await screen.findByText(/abcdef1/);
  expect(post.mock.calls[0][0]).toBe('/api/bisect');
});
