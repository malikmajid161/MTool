import { render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { FolderReview } from '../src/FolderReview';
it('loads only the review for this exact folder', async () => {
  const folder = '/work/app';
  const api = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) =>
    Response.json(
      path === '/api/health-reviews'
        ? [
            { project: '/other/app', review_id: 'wrong' },
            { project: folder, review_id: 'own' },
          ]
        : {
            project: folder,
            summary: 'Source reviewed',
            problems: [
              {
                id: 'h1',
                title: 'Query issue',
                place: { file: 'app.py', line: 19 },
                fix: 'Check parameters',
              },
            ],
            areas: [],
          },
    ),
  );
  render(<FolderReview folder={folder} />);
  expect(await screen.findByText('app.py:19')).toBeVisible();
  expect(api.mock.calls.map(([url]) => url)).toEqual([
    '/api/health-reviews',
    '/api/health-reviews/own',
  ]);
});
