import { act, render, screen, waitFor, within } from '@testing-library/react';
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
import { EvidenceDrawer } from '../src/EvidenceDrawer';
import { EventStream } from './setup';
import running from '../../contracts/examples/running.json';

const check = violation as Check;

describe('required acceptance criteria', () => {
  it('1.2 shows the backend violation values at the broken joint', () => {
    render(<CheckResult check={check} onEvidence={vi.fn()} />);
    expect(screen.getByText('The API confirmed 900. The database saved 950.00.')).toBeVisible();
    const comparison = screen.getByTestId('compared-values');
    expect(within(comparison).getByText('900')).toBeVisible();
    expect(within(comparison).getByText('950.00')).toBeVisible();
    expect(within(comparison).getByRole('img')).toHaveAccessibleName('api confirmed_total 900 does not equal database saved_total 950.00');
    expect(within(comparison).getByRole('img')).toHaveClass('violated');
  });

  it('selects the saved build when opening a report', async()=>{
 mockApi(url=>url.startsWith('/api/checks/')?Response.json({...check,build:'fixed'}):undefined);
 render(<App/>);
 await screen.findByTestId('verdict');
 expect(screen.getByLabelText('Build')).toHaveValue('fixed');
});
it('2.3 expands all fields without marking identity values as unstable', async () => {
    render(<CheckResult check={check} onEvidence={vi.fn()} />);
    expect(screen.queryByText('order_1')).toBeNull();
    for(const toggle of screen.getAllByText('All fields')) await userEvent.click(toggle);
    expect(screen.getAllByText('varies')).toHaveLength(check.comparison.filter(field => field.kind !== 'identity' && field.varies_between_working_runs).length * check.runs.length);
    expect(screen.getAllByText('order_1').length).toBeGreaterThan(0);
  });

  it('3.1 opens evidence for the selected run and stage and restores focus', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    const cell = await screen.findByRole('button', { name: /Open evidence: failing, Database/ });
    expect(cell).toHaveAccessibleName(/950.00.*Open evidence/);
    await user.click(cell);
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(check.runs[2].database.sql)).toBeVisible();
    expect(within(drawer).getByText('Parameters')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell).toHaveFocus();
  });

  it('4.3 shows the exact 409 message and offers the running check', async () => {
    mockApi((_url, init) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({ error: { code: 'check_running', message: 'Check active is still running', check_id: 'active' } }), { status: 409 });
      return undefined;
    });
    render(<App />);
    await screen.findByRole('heading', { name: 'Rule broken, first seen at Database' });
    await userEvent.click(screen.getByRole('button', { name: 'Run check' }));
    expect(await screen.findByText('Check active is still running')).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Open running check' })).toHaveAttribute('href', '?check=active');
  });

  it('uses backend changed field names, including a removed value', () => {
    const run = structuredClone(check.runs[2]);
    run.database.changed_after_first_reading = true;
    run.database.changed_fields = ['saved_total'];
    delete run.database.readings[1].row?.saved_total;
    render(<EvidenceDrawer selection={{ run, stage: 'database', trigger: document.createElement('button') }} onClose={vi.fn()} />);
    const readings = screen.getAllByRole('heading', { name: /Reading at/ });
    expect(within(readings[1].parentElement!).getByText('· changed')).toBeVisible();
    expect(within(readings[1].parentElement!).getByText('Missing')).toBeVisible();
  });

  it('can retry when the result fetch fails after done', async () => {
    let failed = false;
    let finished = false;
    const inProgress = { ...running, check_id: check.check_id };
    mockApi((url) => {
      if (url.startsWith('/api/checks/')) {
        if (failed) { failed = false; throw new Error('disconnected'); }
        return Response.json(finished ? check : inProgress);
      }
      if (url === '/api/checks') return Response.json([finished ? check : inProgress]);
      return undefined;
    });
    render(<App />);
    await screen.findByRole('heading', { name: 'Check is running' });
    await waitFor(() => expect(EventStream.instances).toHaveLength(1));
    failed = true;
    const done = { type: 'done' as const, at: check.finished_at!, step: check.summary, run_id: null };
    await act(async () => EventStream.instances.at(-1)!.emit(done));
    expect(await screen.findByRole('button', { name: 'Retry progress' })).toBeVisible();
    const stream = EventStream.instances.at(-1);
    finished = true;
    await userEvent.click(screen.getByRole('button', { name: 'Retry progress' }));
    await waitFor(() => expect(EventStream.instances.at(-1)).not.toBe(stream));
    await act(async () => EventStream.instances.at(-1)!.emit(done));
    expect(await screen.findByRole('heading', { name: 'Rule broken, first seen at Database' })).toBeVisible();
    expect(screen.queryByText('Cannot reach the Mtool backend.')).not.toBeInTheDocument();
  });

  it('shows the server command and retry when the backend is unreachable', async () => {
    window.history.replaceState(null, '', '/');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Backend unavailable' })).toBeVisible();
    expect(screen.getByText('npm run serve')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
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
    const cell = screen.getByRole('button', { name: new RegExp(`Open evidence: failing, ${example.violation.observed_at === 'api' ? 'API' : example.violation.observed_at === 'browser' ? 'Browser' : 'Database'}`) });
    expect(within(cell).getByText(/First broken stage/)).toBeVisible();
    const stages = screen.getByRole('region', { name: 'Stage rules' });
    expect(within(stages).getAllByRole('heading', { level: 3 }).map(node => node.textContent)).toEqual(example.runs[2].stage_results.map(result => result.statement));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Run for stage rules' }), 'working-1');
    expect(within(stages).getAllByText('Rule held')).toHaveLength(example.runs[0].stage_results.length);
  });
});

function mockApi(override?: (url: string, init?: RequestInit) => Response | undefined) {
  window.history.replaceState(null, '', '/?check='+check.check_id);
  const project: Project = { name: 'Test checkout', rule: check.rule, stage_rules: check.stage_rules, builds: [{ id: 'buggy', label: 'Buggy' }, { id: 'fixed', label: 'Fixed' }], cases: [] };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => override?.(url, init) ?? Response.json(url === '/api/project' ? project : url === '/api/checks' ? [check] : check)));
}

it('brings a previous trace into focus when opened from history', async () => {
  const older = {...check, check_id: 'older', build: 'fixed'};
  mockApi(url => url === '/api/checks' ? Response.json([check, older]) :
    url === '/api/checks/older' ? Response.json(older) : undefined);
  render(<App />);
  await screen.findByTestId('verdict');
  await userEvent.click(within(screen.getByRole('region', {name:'Check history'})).getByRole('link', {name:/fixed/}));
  await waitFor(() => expect(screen.getByRole('heading',{level:1})).toHaveFocus());
  expect(location.search).toBe('?check=older');
  expect(screen.getByLabelText('Build')).toHaveValue('fixed');
});

it('starts at the configured project, previews a local tree and never sends selected files',async()=>{
 mockApi();
 window.history.replaceState(null,'','/?trace');
 render(<App/>);
 expect(await screen.findByRole('heading',{name:'Start a local trace'})).toBeVisible();
 expect(screen.queryByTestId('verdict')).toBeNull();
 const input=screen.getByLabelText('Preview file names only');
 const file=(path:string)=>Object.defineProperty(new File(['private'],path.split('/').at(-1)!), 'webkitRelativePath',{value:path});
 const calls=vi.mocked(fetch).mock.calls.length;
 await userEvent.upload(input,[file('shop/src/cart.ts'),file('shop/.env'),file('shop/mtool.manifest.json')]);
 expect(await screen.findByText('src')).toBeVisible();
 await userEvent.click(screen.getByText('src'));
 expect(await screen.findByText('cart.ts')).toBeVisible();
 expect(screen.queryByText('.env')).toBeNull();
 expect(fetch).toHaveBeenCalledTimes(calls);
 expect(screen.getByRole('button',{name:'Run check'})).toBeDisabled();
 expect(screen.queryByRole('region',{name:'Check history'})).toBeNull();
 await userEvent.click(screen.getByRole('button',{name:'Close preview'}));
 expect(screen.getByRole('button',{name:'Run check'})).toBeEnabled();
});

it('opens changed-input evidence directly from the failure path',async()=>{
 mockApi();render(<App/>);
 const path=await screen.findByRole('group',{name:'Changed input path'});
 await userEvent.click(within(path).getByRole('button',{name:/Database/}));
 expect(within(screen.getByRole('dialog')).getByText(check.runs[2].database.sql)).toBeVisible();
});
it('uses the recorded stage rules to show UI, API and database health',()=>{
 render(<CheckResult check={check} onEvidence={vi.fn()}/>);
 const path=screen.getByRole('group',{name:'Changed input path'});
 expect(within(path).getByRole('button',{name:/Browser.*900.00.*Rule held/})).toBeVisible();
 expect(within(path).getByRole('button',{name:/API.*900.*Rule held/})).toBeVisible();
 expect(within(path).getByRole('button',{name:/Database.*950.00.*Rule broken/})).toBeVisible();
});

it('accepts a GitHub repository and keeps setup separate from the active project',async()=>{
 mockApi();window.history.replaceState(null,'','/?trace');render(<App/>);
 await userEvent.click(await screen.findByRole('button',{name:'GitHub'}));
 const field=screen.getByLabelText('GitHub repository');
 const submit=screen.getByRole('button',{name:'Show setup'});
 for(const invalid of ['https://github.com.evil.test/a/b','https://user@github.com/a/b','https://github.com/a/b?token=test','https://github.com/owner/..','https://github.com/owner/a&b']){
   await userEvent.clear(field);await userEvent.paste(invalid);await userEvent.click(submit);
   expect(screen.getByRole('alert')).toHaveTextContent(/github.com\/owner\/repo/);
   expect(screen.queryByText(/git clone/)).toBeNull();
 }
 await userEvent.clear(field);await userEvent.paste('https://github.com/example/my-shop.git');await userEvent.click(submit);
 expect(screen.getByRole('link',{name:'example/my-shop'})).toHaveAttribute('href','https://github.com/example/my-shop');
 expect(screen.getByText(/git clone/)).toHaveTextContent('https://github.com/example/my-shop.git');
 expect(screen.getByRole('button',{name:'Run check'})).toBeDisabled();
 expect(vi.mocked(fetch).mock.calls.every(([url])=>String(url).startsWith('/api/'))).toBe(true);
});
it('shows the actual failing browser screenshot inline and refuses unrelated images',()=>{
 const data=structuredClone(browserViolation) as Check;
 const {rerender}=render(<CheckResult check={data} onEvidence={vi.fn()}/>);
 const image=screen.getByRole('img',{name:'Screenshot of the browser failure'});
 expect(image).toHaveAttribute('src',data.runs[2].browser.screenshot);
 expect(screen.getByRole('link',{name:'Open full screenshot'})).toHaveAttribute('href',data.runs[2].browser.screenshot);
 data.runs[2].browser.screenshot='https://outside.test/image';
 rerender(<CheckResult check={data} onEvidence={vi.fn()}/>);
 expect(screen.queryByRole('link',{name:'Open full screenshot'})).toBeNull();
});
