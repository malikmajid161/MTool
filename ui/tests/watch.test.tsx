import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { WatchPanel } from '../src/WatchPanel';

function panel(project_id: string) {
  let active = false;
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) =>
    Response.json({
      project_id,
      active: init ? (active = true) : active,
      build: init ? 'fixed' : null,
      message: init ? 'Monitoring' : 'Idle',
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  render(
    <WatchPanel
      project="shop"
      projectId="copy-a"
      build="fixed"
      enabled
      setActive={vi.fn()}
      refresh={vi.fn()}
    />,
  );
  return fetcher;
}

it('starts a server watch for this folder and build', async () => {
  const fetcher = panel('copy-a');
  await userEvent.click(await screen.findByText('Watch changes'));
  expect(await screen.findByText('Stop watching')).toBeEnabled();
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({
    active: true,
    build: 'fixed',
    project_id: 'copy-a',
  });
});

it('blocks changes after another tab switches projects', async () => {
  panel('copy-b');
  expect(await screen.findByText(/project changed/i)).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
});
