import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import plan from '../../contracts/examples/investigation-plan.json';
import applied from '../../contracts/examples/investigation-applied.json';
import localized from '../../contracts/examples/investigation-localized.json';
import { InvestigationView } from '../src/InvestigationView';

function setup(data: typeof plan | typeof applied | typeof localized) {
  window.history.replaceState(null, '', '/?investigation=' + data.investigation_id);
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_, init) =>
      init?.method === 'POST'
        ? Response.json({ error: { code: 'file_changed', message: 'Source changed' } }, { status: 409 })
        : Response.json(data),
    );
  render(<InvestigationView id={data.investigation_id} />);
  return fetcher;
}
it('shows the exact plan and sends one explicit approval, never retries on stale files', async () => {
  const fetcher = setup(plan);
  const p = plan.proposals.at(-1)!;
  const button = await screen.findByRole('button', { name: 'Approve and fix' });
  for (const text of [...p.plan!.steps, ...p.plan!.tested, ...p.plan!.not_tested])
    expect(within(button.closest('section')!).getAllByText(text)[0]).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  expect(await screen.findByText('Source changed')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Test again' })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][0]).toBe(
    '/api/investigations/' + plan.investigation_id + '/proposals/' + p.id + '/apply',
  );
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({ plan_id: p.plan!.plan_id });
});
it('shows applied cases, report and undo', async () => {
  setup(applied);
  expect(await screen.findByRole('button', { name: 'Undo fix' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Download report' })).toHaveAttribute(
    'href',
    expect.stringMatching(/\/report$/),
  );
  expect(screen.queryByText('Approve and fix')).toBeNull();
});
it('explains the finding and keeps rejected predictions and evidence', async () => {
  setup(localized);
  expect(await screen.findByText(localized.summary)).toBeVisible();
  expect(screen.getByText(localized.ai.message)).toBeVisible();
  expect(screen.getByRole('heading', { name: localized.suspects[0].title }).firstElementChild?.tagName).toBe(
    'S',
  );
  fireEvent.click(screen.getByRole('link', { name: 'Writes' }));
  expect(await screen.findByText('Wrong value written here')).toBeVisible();
});

import { App } from '../src/App';
import violation from '../../contracts/examples/violation.json';
import { waitFor } from '@testing-library/react';

it('opens a saved trace and resumes only its own plan directly in results', async () => {
  window.history.replaceState(null, '', '/?trace');
  const saved = { ...violation, check_id: plan.check_id, build: 'previous' };
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (init?.method === 'POST') return Response.json({}, { status: 202 });
    if (url === '/api/project')
      return Response.json({ builds: [], name: 'Shop', cases: [], rule: violation.rule });
    if (url === '/api/checks') return Response.json([violation, saved]);
    if (url === '/api/investigations')
      return Response.json([{ ...plan, check_id: 'unrelated', investigation_id: 'other' }, plan]);
    if (url === '/api/investigations/' + plan.investigation_id) return Response.json(plan);
    return Response.json(url === '/api/checks/' + saved.check_id ? saved : violation);
  });
  render(<App />);
  fireEvent.click(
    await within(await screen.findByRole('region', { name: 'Check history' })).findByRole('link', {
      name: /previous/,
    }),
  );
  const approve = await screen.findByRole('button', { name: 'Approve and fix' }, { timeout: 4000 });
  expect(location.search).toBe('?check=' + saved.check_id);
  const posts = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(posts()).toHaveLength(0);
  fireEvent.click(approve);
  fireEvent.click(approve);
  await waitFor(() => expect(posts()).toHaveLength(1));
  const p = plan.proposals.at(-1)!;
  expect(posts()[0][0]).toBe(
    '/api/investigations/' + plan.investigation_id + '/proposals/' + p.id + '/apply',
  );
  expect(JSON.parse(String(posts()[0][1]?.body))).toEqual({ plan_id: p.plan!.plan_id });
});
it('starts a new investigation for the selected trace and offers code review', async () => {
  window.history.replaceState(null, '', '/?check=' + localized.check_id);
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (url === '/api/project')
      return Response.json({ builds: [], name: 'Shop', cases: [], rule: violation.rule });
    if (url === '/api/checks') return Response.json([]);
    if (url === '/api/investigations')
      return Response.json(init?.method === 'POST' ? { investigation_id: localized.investigation_id } : []);
    if (url === '/api/investigations/' + localized.investigation_id) return Response.json(localized);
    return Response.json({ ...violation, check_id: localized.check_id });
  });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Find the cause' }, { timeout: 4000 }));
  fireEvent.click(await screen.findByRole('link', { name: 'Propose a fix' }));
  expect(await screen.findByText('Source location')).toBeVisible();
  const posts = fetcher.mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(String(posts[0][1]?.body))).toEqual({ check_id: localized.check_id });
});
it('links the write, source range and every proposed fix to their evidence', async () => {
  setup(plan);
  const report = await screen.findByRole('region', { name: 'Investigation findings' });
  expect(within(report).getByRole('link', { name: /save-order.js:3–4/ })).toHaveAttribute(
    'href',
    '#view=' + plan.code[0].id,
  );
  expect(within(report).getByRole('link', { name: 'INSERT orders' })).toHaveAttribute(
    'href',
    '#view=' + plan.writes[0].id,
  );
  expect(within(report).getByText('orders.total')).toBeVisible();
  fireEvent.click(within(report).getByText('Review scope and next checks'));
  const latest=plan.proposals.at(-1)!;
  const table=within(report).getByRole('region',{name:'Test outcomes for '+latest.id});
  expect(within(table).getAllByRole('row')).toHaveLength(1+latest.verification!.phases.flatMap(phase=>phase.cases).length);
  for (const p of plan.proposals)
    expect(within(report).getByRole('link', { name: p.id + ' · ' + p.status })).toHaveAttribute(
      'href',
      '#view=' + p.id,
    );
});
