import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Check, Project } from '../../contracts/evidence';
import violation from '../../contracts/examples/violation.json';
import error from '../../contracts/examples/error.json';
import apiViolation from '../../contracts/examples/violation-api.json';
import databaseViolation from '../../contracts/examples/violation-database.json';
import browserViolation from '../../contracts/examples/violation-browser.json';
import { App } from '../src/App';
import { CheckResult } from '../src/CheckResult';

const check = violation as Check;

describe('required acceptance criteria', () => {
  it('1.2 shows the backend violation values at the broken joint', () => {
    render(<CheckResult check={check} onEvidence={vi.fn()} />);
    const comparison = screen.getByTestId('compared-values');
    expect(within(comparison).getByText('900')).toBeVisible();
    expect(within(comparison).getByText('950.00')).toBeVisible();
    expect(within(comparison).getByRole('img')).toHaveAccessibleName('api confirmed_total 900 does not equal database saved_total 950.00');
    expect(within(comparison).getByRole('img')).toHaveClass('violated');
  });

  it('2.3 preserves and labels every field that varies', () => {
    render(<CheckResult check={check} onEvidence={vi.fn()} />);
    expect(screen.getAllByText('varies')).toHaveLength(check.comparison.filter(field => field.varies_between_working_runs).length * check.runs.length);
    expect(screen.getAllByText('order_1').length).toBeGreaterThan(0);
  });

  it('3.1 opens evidence for the selected run and stage and restores focus', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    const cell = await screen.findByRole('button', { name: 'Open evidence: failing, Database' });
    await user.click(cell);
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(check.runs[2].database.sql)).toBeVisible();
    expect(within(drawer).getByText('Parameters')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell).toHaveFocus();
  });

  it('4.3 shows the exact 409 message and offers the running check', async () => {
    let conflict = false;
    mockApi((url, init) => {
      if (init?.method === 'POST') { conflict = true; return new Response(JSON.stringify({ error: { code: 'check_running', message: 'Check active is still running' } }), { status: 409 }); }
      if (url === '/api/checks' && conflict) return Response.json([{ ...check, check_id: 'active', status: 'running', verdict: null }]);
      return undefined;
    });
    render(<App />);
    await screen.findByRole('heading', { name: 'Rule broken, first seen at Database' });
    await userEvent.click(screen.getByRole('button', { name: 'Run check' }));
    expect(await screen.findByText('Check active is still running')).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Open running check' })).toHaveAttribute('href', '?check=active');
  });

  it('4.5 shows the backend error and no verdict', () => {
    render(<CheckResult check={error as Check} onEvidence={vi.fn()} />);
    expect(screen.getByText(error.error)).toBeVisible();
    expect(screen.queryByTestId('verdict')).not.toBeInTheDocument();
    expect(screen.queryByTestId('compared-values')).not.toBeInTheDocument();
  });

  it.each([apiViolation, databaseViolation, browserViolation])('uses violation labels and ordered stage results for $build', async example => {
    render(<CheckResult check={example as Check} onEvidence={vi.fn()} />);
    const values = screen.getByTestId('compared-values');
    expect(within(values).getByText(example.violation.left_label)).toBeVisible();
    expect(within(values).getByText(example.violation.right_label)).toBeVisible();
    const cell = screen.getByRole('button', { name: `Open evidence: failing, ${example.violation.observed_at === 'api' ? 'API' : example.violation.observed_at === 'browser' ? 'Browser' : 'Database'}` });
    expect(within(cell).getByText(/First broken stage/)).toBeVisible();
    const stages = screen.getByRole('region', { name: 'Stage rules' });
    expect(within(stages).getAllByRole('heading', { level: 3 }).map(node => node.textContent)).toEqual(example.runs[2].stage_results.map(result => result.statement));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Run for stage rules' }), 'working-1');
    expect(within(stages).getAllByText('Rule held')).toHaveLength(example.runs[0].stage_results.length);
  });
});

function mockApi(override?: (url: string, init?: RequestInit) => Response | undefined) {
  window.history.replaceState(null, '', '/');
  const project: Project = { name: 'Demo shop', rule: check.rule, stage_rules: check.stage_rules, builds: [{ id: 'buggy', label: 'Buggy' }, { id: 'fixed', label: 'Fixed' }], cases: [] };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => override?.(url, init) ?? Response.json(url === '/api/project' ? project : url === '/api/checks' ? [check] : check)));
}
