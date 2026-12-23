import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { Home } from '../src/Site';
import { ExaminationReport } from '../src/ExaminationReport';
const report = {
  schema_version: 1,
  examination_id: 'scan1',
  folder: '/apps/one',
  project: 'one',
  runs: false,
  status: 'finished',
  summary: 'Read source',
  steps: [
    {
      id: 'browser',
      name: 'Browser',
      status: 'blocked',
      why: 'Page found',
      message: 'Missing server',
      tools: [],
    },
  ],
  fixed: [],
  limits: ['No database'],
  risks: [],
  parts: [],
  areas: [],
  problems: [
    {
      id: 'p1',
      title: 'Missing test',
      state: 'returned',
      proof: 'read',
      related: [],
      evidence: [],
      more_places: [],
    },
  ],
};
it('shows the project agent first and starts read-only on folder selection', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (path, options) =>
      Response.json(
        options?.method === 'POST'
          ? { examination_id: 'scan1' }
          : path === '/api/folders'
            ? { path: '/apps', folders: [{ name: 'one', path: report.folder }] }
            : path === '/api/examinations/scan1'
              ? report
              : [],
      ),
    );
  render(<Home />);
  fireEvent.click(await screen.findByText('one'));
  expect(await screen.findByText('Read source')).toBeVisible();
  expect(
    api.mock.calls
      .filter(([, o]) => o?.method === 'POST')
      .map(([, o]) => JSON.parse(String(o?.body))),
  ).toEqual([{ folder: report.folder, allow_runs: false, fresh: false }]);
  expect(screen.getByText('Missing server')).toBeVisible();
  expect(screen.getByText('No database')).toBeVisible();
  expect(screen.getByText('Returned')).toBeVisible();
});
it('only requests execution after the explicit button', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_, options) =>
      Response.json(
        options?.method === 'POST' ? { examination_id: 'scan2' } : report,
      ),
    );
  const open = vi.fn();
  render(<ExaminationReport id="scan1" open={open} />);
  fireEvent.click(
    await screen.findByText("Run the project's tests and page as well"),
  );
  await waitFor(() => expect(open).toHaveBeenCalledWith('scan2'));
  expect(
    JSON.parse(
      String(api.mock.calls.find(([, o]) => o?.method === 'POST')?.[1]?.body),
    ),
  ).toEqual({ folder: report.folder, allow_runs: true, fresh: false });
});
