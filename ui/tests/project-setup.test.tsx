import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ProjectSetup } from '../src/ProjectSetup';

it('inspects the nested project and waits for explicit command consent', async () => {
  const responses = [
    {
      path: '/work',
      parent: null,
      folders: [{ path: '/work/LearnAI', name: 'LearnAI', is_project: true }],
    },
    {
      folder: '/work/LearnAI',
      name: 'LearnAI',
      ready: false,
      commands: ['npm test'],
      disabled: [],
      notes: [],
    },
    { setup_id: 's' },
    {
      status: 'waiting',
      log: [{ from: 'mtool', text: 'npm test' }],
      question: { kind: 'yes_no', text: 'Run them?', question_id: 'q1' },
    },
    {},
    { status: 'stopped', log: [] },
  ];
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) =>
      Response.json(url === '/api/projects' ? [] : responses.shift()),
    );
  render(<ProjectSetup />);
  fireEvent.click(await screen.findByText('LearnAI'));
  fireEvent.click(await screen.findByText('Review setup'));
  expect(await screen.findByText('Run them?')).toBeVisible();
  expect(api.mock.calls.some(([url]) => String(url).endsWith('/answer'))).toBe(
    false,
  );
  fireEvent.click(screen.getByText('No'));
  expect(await screen.findByText('Setup stopped.')).toBeVisible();
  expect(api).toHaveBeenCalledWith(
    '/api/setups/s/answer',
    expect.objectContaining({
      body: JSON.stringify({ question_id: 'q1', answer: 'no' }),
    }),
  );
});
it('explains unsupported projects without offering to run commands', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    Response.json(
      url === '/api/projects'
        ? []
        : url === '/api/projects/inspect'
          ? {
              folder: '/work/LearnAI',
              ready: false,
              commands: null,
              disabled: [],
              notes: [],
              problem: 'No PostgreSQL package was found in package.json',
            }
          : {
              path: '/work',
              folders: [{ name: 'LearnAI', path: '/work/LearnAI' }],
            },
    ),
  );
  render(<ProjectSetup />);
  fireEvent.click(await screen.findByText('LearnAI'));
  fireEvent.click(await screen.findByText(/Why automatic database tracing/));
  expect(await screen.findByText(/No PostgreSQL/)).toBeVisible();
  expect(screen.getByText('Check a running website')).toHaveAttribute(
    'href',
    '?site',
  );
  expect(screen.queryByText('Review setup')).toBeNull();
});
it('opens trace setup directly and keeps folder selection available without demo history', async () => {
  window.history.replaceState(null, '', '/?check=old-demo');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    Response.json(
      url === '/api/project'
        ? {
            name: 'Demo shop',
            folder: '/mtool',
            builds: [{ id: 'buggy', label: 'Bug in the saved total' }],
            cases: [],
            rule: {},
          }
        : url === '/api/folders'
          ? { path: '/home', folders: [] }
          : [],
    ),
  );
  render(<App />);
  expect(await screen.findByRole('heading',{name:'Local trace'})).toBeVisible();
  expect(screen.getByText('Inspect folder')).toBeVisible();
  fireEvent.click(screen.getByText('Scan folder'));
  expect(await screen.findByText('Select folder')).toBeVisible();
  fireEvent.click(screen.getByText('Project setup'));
  expect(await screen.findByText('Inspect folder')).toBeVisible();
  expect(location.search).toBe('?trace');
  expect(screen.queryByText(/Demo shop/i)).toBeNull();
  expect(screen.queryByText('Run check')).toBeNull();
  expect(screen.queryByText('Check history')).toBeNull();
});
import { App } from '../src/App';

it('keeps folder navigation in place and distinguishes forward and back', async () => {
  const folders = Array.from({length: 6}, (_,i)=>({name:'Folder '+i,path:'/work/'+i,is_project:false}));
  vi.spyOn(globalThis,'fetch').mockImplementation(async url =>
    Response.json(String(url).includes('/folders') ? {path:'/work', parent:null, folders} : []));
  render(<ProjectSetup/>);
  const next = await screen.findByRole('button',{name:'Next'});
  fireEvent.click(next);
  expect(screen.getByText('Folder 5').closest('.setup-folders')).toHaveAttribute('data-direction','next');
  expect(next).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Previous'}));
  expect(screen.getByText('Folder 0').closest('.setup-folders')).toHaveAttribute('data-direction','previous');
  expect(screen.getByRole('button',{name:'Next'})).toBe(next);
});
