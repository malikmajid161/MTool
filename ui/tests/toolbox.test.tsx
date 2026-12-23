import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { Toolbox } from '../src/Toolbox';

it('scopes requests to the active project, clears credentials and preserves informational outcomes', async () => {
  const tool = {
    id: 'fixture',
    name: 'Fixture tool',
    group: 'api',
    state: 'ready',
    fields: [
      {
        name: 'token',
        label: 'Token',
        type: 'secret',
        default: '',
        options: [],
      },
      {
        name: 'size',
        label: 'Size',
        type: 'number',
        default: '3',
        options: [],
      },
    ],
  };
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url, options) =>
      Response.json(
        options?.method === 'POST'
          ? { run_id: 'run1' }
          : url === '/api/project'
            ? { project_id: 'p1', folder: '/shop' }
            : url === '/api/toolbox'
              ? [tool]
              : url === '/api/tool-runs/run1'
                ? {
                    run_id: 'run1',
                    status: 'finished',
                    tool_name: tool.name,
                    outcome: 'info',
                    summary: 'Observed values',
                    steps: [],
                    metrics: [],
                    tables: [],
                    problems: [],
                    files: [],
                  }
                : url === '/api/project-checks'
                  ? { checks: [], unreadable: [] }
                  : [],
      ),
    );
  render(<Toolbox />);
  fireEvent.click(await screen.findByText('Fixture tool'));
  const token = screen.getByLabelText('Token');
  fireEvent.change(token, { target: { value: 'synthetic' } });
  fireEvent.click(screen.getByText('Run tool'));
  await waitFor(() => expect(token).toHaveValue(''));
  expect(await screen.findByText('Observed values')).toBeVisible();
  expect(screen.queryByText(/passed/i)).toBeNull();
  expect(
    JSON.parse(
      String(api.mock.calls.find(([, o]) => o?.method === 'POST')?.[1]?.body),
    ),
  ).toMatchObject({
    project_id: 'p1',
    inputs: { token: 'synthetic', size: '3' },
  });
});
