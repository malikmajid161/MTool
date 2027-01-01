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
it('shows the project agent first and separates browsing from read-only analysis', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (path, options) =>
      Response.json(
        options?.method === 'POST'
          ? { examination_id: 'scan1' }
          : String(path).startsWith('/api/folders')
            ? { path: '/apps', folders: [{ name: 'one', path: report.folder }] }
            : path === '/api/examinations/scan1'
              ? report
              : [],
      ),
    );
  window.history.replaceState(null,'','/?projects');
  render(<Home />);
  const browse = await screen.findByText('Browse');
  fireEvent.click(screen.getByLabelText(/Recheck folders after big changes/));
  expect(screen.queryByText('one')).toBeNull();
  fireEvent.click(browse);
  fireEvent.click(await screen.findByText('one'));
  await waitFor(() =>
    expect(
      api.mock.calls.some(([url]) => String(url).startsWith('/api/folders?')),
    ).toBe(true),
  );
  expect(api.mock.calls.some(([, o]) => o?.method === 'POST')).toBe(false);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Analyze one' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Analyze one' }));
  expect(await screen.findByText('Read source')).toBeVisible();
  expect(
    api.mock.calls
      .filter(([, o]) => o?.method === 'POST')
      .map(([, o]) => JSON.parse(String(o?.body))),
  ).toEqual([{ folder: report.folder, allow_runs: false, fresh: false }]);
  fireEvent.click(screen.getAllByText('Analysis steps').find(el => el.tagName === 'SUMMARY')!);
  expect(document.querySelector('#steps [data-step=blocked]')).toBeTruthy();
  expect(document.querySelector('#steps .step-check')).toBeNull();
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
it('does not keep an older report visible while another ID loads', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (path) =>
      String(path).endsWith('scan1')
        ? Response.json(report)
        : Response.json({ error: { message: 'Unavailable' } }, { status: 503 }),
    );
  const { rerender } = render(<ExaminationReport id="scan1" open={vi.fn()} />);
  await screen.findByText('Read source');
  rerender(<ExaminationReport id="scan2" open={vi.fn()} />);
  await screen.findByRole('alert');
  expect(screen.queryByText('Read source')).toBeNull();
  expect(api.mock.calls.some(([, o]) => o?.method === 'POST')).toBe(false);
});
it('recovers from a disconnected report request without running commands', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json(report));
  render(<ExaminationReport id="scan1" open={vi.fn()} />);
  fireEvent.click(await screen.findByText('Reload report'));
  expect(await screen.findByText('Read source')).toBeVisible();
  expect(api).toHaveBeenCalledTimes(2);
});
it('locks the stop action while a step finishes and posts only once', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_, o) =>
      Response.json(
        o?.method === 'POST' ? {} : { ...report, status: 'running' },
      ),
    );
  render(<ExaminationReport id="scan1" open={vi.fn()} />);
  const stop = await screen.findByText('Stop after current step');
  fireEvent.click(stop);
  fireEvent.click(stop);
  expect(await screen.findByText('Stopping after this step…')).toBeDisabled();
  expect(api.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(
    1,
  );
  expect(
    screen.queryByText("Run the project's tests and page as well"),
  ).toBeNull();
});
import { EventStream } from './setup';
import { act } from '@testing-library/react';
it('streams real step text and switches to polling when the connection drops', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ ...report, status: 'running' }),
  );
  render(<ExaminationReport id="scan1" open={vi.fn()} />);
  await screen.findByText('Read source');
  const stream = EventStream.instances.at(-1)!;
  act(() =>
    stream.onmessage?.({
      data: JSON.stringify({
        type: 'progress',
        at: '2026-01-02T12:00:00Z',
        step: 'Inspecting <src> files',
      }),
    } as MessageEvent),
  );
  expect(await screen.findByText('Inspecting <src> files')).toBeVisible();
  act(() => stream.onerror?.());
  expect(screen.getByText('Checking for updates')).toBeVisible();
});
it('keeps recent projects compact and makes earlier runs available separately', async () => {
  window.history.replaceState(null, '', '/');
  const rows = [
    { ...report, examination_id: 'latest', started_at: '2026-12-23T12:00:00Z' },
    { ...report, examination_id: 'old', started_at: '2026-12-22T12:00:00Z' },
    {
      ...report,
      folder: '/tmp/build',
      project: 'scratch',
      examination_id: 'tmp',
      started_at: '2026-12-21T12:00:00Z',
    },
  ];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) =>
    Response.json(path === '/api/examinations' ? rows : []),
  );
  window.history.replaceState(null,'','/?projects');
  render(<Home />);
  await screen.findByText('one');
  expect(screen.getAllByText('one')).toHaveLength(1);
  expect(screen.queryByText('Read source')).toBeNull();
  expect(screen.queryByText('scratch')).toBeNull();
  fireEvent.click(screen.getByText('All reports'));
  expect(screen.getByText('scratch')).toBeVisible();
  expect(screen.getAllByText('one')).toHaveLength(2);
});
it('opens a fix checklist and rechecks the original folder without executing commands', async () => {
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_, init) =>
      Response.json(
        init?.method === 'POST'
          ? { examination_id: 'scan2', applied: { status: 'applied', message: 'Done' } }
          : {
              ...report,
              problems: [
                { ...report.problems[0], fix: 'Add a test for empty input.' },
              ],
            },
      ),
    );
  const open = vi.fn();
  render(<ExaminationReport id="scan1" open={open} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Review fixes' }));
  expect(
    screen.getByRole('region', { name: 'Fix checklist' }),
  ).toHaveTextContent('Add a test for empty input.');
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Recheck folder'));
  await waitFor(() => expect(open).toHaveBeenCalledWith('scan2'));
  expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toEqual({
    folder: report.folder,
    allow_runs: false,
    fresh: true,
  });
});

it('shows editable file drafts and scopes approval to a tested folder plan', async () => {
  const problems = [
    'The project has no README',
    'There is no list of changes',
    'No tests run when code is pushed',
  ].map((title, i) => ({ ...report.problems[0], id: 'p' + i, title }));
  const repair = {
    plan_id: 'plan1',
    diff: '+ # one',
    retest: 'Run document checks',
    verified: true,
  };
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_, init) =>
      Response.json(
        init?.method === 'POST'
          ? { examination_id: 'scan2', applied: { status: 'applied', message: 'Done' } }
          : {
              ...report,
              problems: [{ ...problems[0], repair }, ...problems.slice(1)],
            },
      ),
    );
  const open = vi.fn();
  render(<ExaminationReport id="scan1" open={open} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Review fixes' }));
  expect(screen.getByText('Tested in a copy')).toBeVisible();
  expect(screen.getByText('+ # one')).toBeVisible();
  fireEvent.click(screen.getByText('2 findings need manual work'));
  expect(screen.getByLabelText('CHANGELOG.md')).toHaveValue(
    '# Changelog\n\n## Unreleased\n',
  );
  const picker=screen.getByRole('combobox',{name:'Choose a manual finding'});
  const draft=screen.getByLabelText('CHANGELOG.md');
  fireEvent.change(draft,{target:{value:'My draft'}});
  fireEvent.change(picker,{target:{value:'p2'}});
  expect(draft).not.toBeVisible();
  expect(screen.getByText(/package-lock.json/)).toBeVisible();
  fireEvent.change(picker,{target:{value:'p1'}});
  expect(draft).toHaveValue('My draft');
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('radio', { name: /In my project/ }));
  fireEvent.click(screen.getByText('Approve and fix'));
  fireEvent.click(await screen.findByRole('button', { name: 'Open the new report' }));
  expect(open).toHaveBeenCalledWith('scan2', 'No behavior evidence was recorded.');
  expect(api.mock.calls[1][0]).toBe(
    '/api/examinations/scan1/problems/p0/apply',
  );
  expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toEqual({ plan_id: 'plan1', into_new_folder: false });
});
it('blocks another approval after a stale plan and offers a fresh scan', async () => {
  const repair = {
    plan_id: 'plan1',
    diff: '+ # one',
    retest: 'Run document checks',
    verified: true,
  };
  const api = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_, init) =>
      init?.method === 'POST'
        ? Response.json(
            { error: { code: 'file_changed', message: 'Project changed' } },
            { status: 409 },
          )
        : Response.json({
            ...report,
            problems: [{ ...report.problems[0], repair }],
          }),
    );
  const open = vi.fn();
  render(<ExaminationReport id="scan1" open={open} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Review fixes' }));
  expect(screen.queryByText(/move downloaded files/i)).toBeNull();
  fireEvent.click(screen.getByText('Approve and fix'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Project changed');
  expect(screen.queryByText('Approve and fix')).toBeNull();
  expect(screen.getByText('Recheck folder')).toBeEnabled();
  expect(open).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledTimes(2);
});
it('reports a real rollback response without navigating to a success report', async () => {
  const repair = {
    verified: true,
    plan_id: 'plan1',
    diff: '+ fixed',
    retest: 'Run tests',
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) =>
    Response.json(
      init?.method === 'POST'
        ? { status: 'rolled_back', message: 'Original restored' }
        : { ...report, problems: [{ ...report.problems[0], repair }] },
    ),
  );
  const open = vi.fn();
  render(<ExaminationReport id="scan1" open={open} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Review fixes' }));
  fireEvent.click(screen.getByText('Approve and fix'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Not fixed. Your original file is unchanged.Original restored',
  );
  expect(open).not.toHaveBeenCalled();
});
it('opens Desktop as a chooser before any scan and lets the user pick a child', async () => {
  const api = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, o) =>
    Response.json(
      o?.method === 'POST'
        ? { examination_id: 'scan1' }
        : url === '/api/examinations/scan1'
          ? report
          : String(url).startsWith('/api/folders')
            ? String(url).includes('one')
              ? { path: '/Desktop/one', folders: [] }
              : {
                  path: '/Desktop',
                  folders: [{ name: 'one', path: '/Desktop/one' }],
                }
            : [],
    ),
  );
  window.history.replaceState(null,'','/?projects');
  render(<Home />);
  fireEvent.change(await screen.findByPlaceholderText('Paste path or URL'), {
    target: { value: '/Desktop' },
  });
  fireEvent.click(screen.getByLabelText(/Recheck folders after big changes/));
  fireEvent.click(screen.getByText('Check folder'));
  expect(
    await screen.findByText('Choose a project inside this folder'),
  ).toBeVisible();
  expect(api.mock.calls.some(([, o]) => o?.method === 'POST')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Analyze one' }));
  await screen.findByText('Read source');
  expect(
    JSON.parse(
      String(api.mock.calls.find(([, o]) => o?.method === 'POST')?.[1]?.body),
    ).folder,
  ).toBe('/Desktop/one');
});
it('lets a running Desktop review browse inside without starting another scan', async () => {
  const api = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    Response.json(
      String(url).startsWith('/api/folders')
        ? {
            path: '/Desktop',
            folders: [{ name: 'one', path: '/Desktop/one' }],
          }
        : url === '/api/projects'
          ? []
          : {
              ...report,
              status: 'running',
              folder: '/Desktop',
              project: 'Desktop',
            },
    ),
  );
  render(<ExaminationReport id="scan1" open={vi.fn()} />);
  fireEvent.click(await screen.findByText('Choose a subfolder'));
  expect(await screen.findByText('one')).toBeVisible();
  expect(api.mock.calls.some(([, o]) => o?.method === 'POST')).toBe(false);
});
it('stops the parent before submitting a child source review', async () => {
  let stopped = false;
  const posts: string[] = [];
  const open = vi.fn();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'POST') {
      posts.push(String(url));
      if (String(url).endsWith('/stop')) {
        stopped = true;
        return Response.json({});
      }
      return Response.json({ examination_id: 'scan2' });
    }
    if (String(url).startsWith('/api/folders'))
      return Response.json(
        String(url).includes('one')
          ? { path: '/Desktop/one', folders: [] }
          : {
              path: '/Desktop',
              folders: [{ name: 'one', path: '/Desktop/one' }],
            },
      );
    if (url === '/api/projects') return Response.json([]);
    return Response.json({
      ...report,
      status: stopped ? 'stopped' : 'running',
      folder: '/Desktop',
      project: 'Desktop',
    });
  });
  render(<ExaminationReport id="scan1" open={open} />);
  fireEvent.click(await screen.findByText('Choose a subfolder'));
  fireEvent.click(await screen.findByRole('button', { name: 'Analyze one' }));
  await waitFor(() => expect(open).toHaveBeenCalledWith('scan2'));
  expect(posts).toEqual(['/api/examinations/scan1/stop', '/api/examinations']);
});
it('renders project command failures as runtime evidence and keeps output inert', async () => {
  const output = 'Make failed <img src=x onerror=alert(1)>';
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      ...report,
      runs: true,
      problems: [
        {
          ...report.problems[0],
          proof: 'ran',
          title: 'Make tests fail',
          evidence: [output],
        },
      ],
    }),
  );
  render(<ExaminationReport id="scan1" open={vi.fn()} />);
  expect(await screen.findByText('Observed during execution')).toBeVisible();
  fireEvent.click(screen.getByText('Supporting evidence'));
  expect(screen.getByText(output)).toBeVisible();
  expect(screen.getByText(output).querySelector('img')).toBeNull();
});
it('explains the limit of a saved static scan without calling it a clean runtime check', async () => {
  const limit =
    'web: 2 failed requests not counted, because the pages were opened without their server';
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      ...report,
      runs: true,
      limits: [
        limit,
        'Nothing found means that these steps found nothing. It does not prove that the project has no mistakes',
      ],
    }),
  );
  render(<ExaminationReport id="scan1" open={vi.fn()} />);
  expect(
    await screen.findByText('Browser check used a separate server'),
  ).toBeVisible();
  expect(screen.getByText(/2 failed requests/)).toBeVisible();
  expect(screen.queryByText(/Nothing found means/)).toBeNull();
});


it('keeps the backend report ID distinct from generated temporary folder names',async()=>{
  const project='mtool-toolchain-ui-542beb23-6636-4d40-91b4-8b2e43c95201';
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({
    ...report,project,folder:'/tmp/'+project,started_at:'2026-12-23T22:30:58Z'
  }));
  render(<ExaminationReport id="scan1" open={vi.fn()}/>);
  expect(await screen.findByRole('heading',{name:'mtool-toolchain-ui'})).toBeVisible();
  expect(screen.getByText('scan1')).toBeVisible();
  fireEvent.click(screen.getByText('Project details'));
  expect(screen.getByText('/tmp/'+project,{selector:'.report-path code'})).toBeVisible();
});
it('makes a build-only review gap visible before the summary', async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json(report));
  render(<ExaminationReport id="scan1" open={vi.fn()}/>);
  const scope = await screen.findByRole('region',{name:'Review scope'});
  expect(scope).toHaveTextContent('No application components identified');
  expect(scope).toHaveTextContent('Assets');
  expect(scope.compareDocumentPosition(screen.getByText('Read source')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
it('distinguishes Unity cache packages from game code', async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...report, parts:[{folder:'Library/PackageCache/pkg',name:'pkg',missing:[],kind:'package'}]}));
  render(<ExaminationReport id="scan1" open={vi.fn()}/>);
  expect(await screen.findByRole('region',{name:'Review scope'})).toHaveTextContent('Unity package cache');
});
it('shows the source count only on completed steps',async()=>{
 vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...report,steps:[{...report.steps[0],status:'done',checked:{files:17},tools:[],duration_ms:30,found:0}]}))
 render(<ExaminationReport id="scan1" open={vi.fn()}/>)
 expect(await screen.findByText(/17 source files checked/)).toBeTruthy()
})

it('offers the saved local plan for a compared GitHub finding', async () => {
  const {EvidenceReview}=await import('../src/EvidenceReview');
  const id='20261228182804-7ca1b5', local='20261228184035-00d20b';
  vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json([id])).mockResolvedValueOnce(Response.json({
    id,commit:'a'.repeat(40),excluded:[],missing:[],checks:[],local,matched:['h5']
  }));
  render(<EvidenceReview id={id} receipt={{read:[],seen:0,excluded:0,limited:false,unity:false}} problems={[{...report.problems[0],id:'h5'}] as any}/>);
  expect(await screen.findByRole('link',{name:'Review local fix'})).toHaveAttribute('href','?examination='+local+'#fix-checklist');
});
it('does not open an original-folder report as proof for a sibling copy', async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async (_,init)=>Response.json(init?.method==='POST'
    ? {examination_id:'scan2',applied:{status:'applied',folder:'/apps/copy',message:'Applied'}}
    : {...report,problems:[{...report.problems[0],repair:{plan_id:'plan1',verified:true,diff:'+ # one',retest:'Check'}}]}));
  const open=vi.fn();
  render(<ExaminationReport id="scan1" open={open}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Fix this'}));
  fireEvent.click(screen.getByText('Approve and fix'));
  expect(await screen.findByRole('button',{name:'Check changed copy'})).toBeVisible();
  expect(open).not.toHaveBeenCalled();
});
it('undoes a fixed copy and says why a finding has no fix',async()=>{
  const api=vi.spyOn(globalThis,'fetch').mockImplementation(async (url,init)=>Response.json(init?.method==='POST'
    ? String(url).endsWith('/undo') ? {status:'undone',message:'Removed the copy at /apps/copy.'} : {examination_id:'scan2',applied:{status:'applied',folder:'/apps/copy',message:'Applied'}}
    : {...report,problems:[{...report.problems[0],repair:{plan_id:'plan1',verified:true,diff:'+ # one',retest:'Check'}},{...report.problems[0],id:'p9',title:'Second',preview:{status:'unavailable',reason:'A person has to decide this.'}}]}));
  render(<ExaminationReport id="scan1" open={vi.fn()}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Fix this'}));
  fireEvent.click(screen.getByText('Approve and fix'));
  expect(await screen.findByText('Change applied. Functionality unverified.')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Undo and remove the copy'}));
  expect(await screen.findByText('Removed the copy at /apps/copy.')).toBeVisible();
  expect(JSON.parse(String(api.mock.calls.at(-1)?.[1]?.body))).toEqual({folder:'/apps/copy'});
  fireEvent.click(screen.getByText('Second'));
  fireEvent.click(screen.getByRole('button',{name:'How to fix it'}));
  expect(screen.getByText('A person has to decide this.')).toBeVisible();
});
it('disables approval when a ready preview names a different target from the tested change', async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({
    ...report,problems:[{...report.problems[0],
      preview:{status:'ready',file:'README.md',content:'# Log'},
      repair:{plan_id:'one',verified:true,diff:'+ create CHANGELOG.md (1 lines)\n\n# Log',retest:'Check'}
    }]
  }));
  render(<ExaminationReport id="scan1" open={vi.fn()}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Review fixes'}));
  expect(screen.queryByText('Approve and fix')).toBeNull();
  expect(screen.getByText(/preview differs/)).toBeVisible();
});
it('puts the receipt for a fixed copy before the old findings and hides repeat approval', async () => {
  const item={...report.problems[0],repair:{plan_id:'one',verified:true,diff:'+ # one',retest:'Review'}};
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({
    ...report,problems:[item],last_repair:{kind:'applied',source:'scan1',report:'scan2',problem:'p1',title:item.title,
      file:'CHANGELOG.md',folder:'/apps/one-mtool-fixes',original:report.folder,at:'2026-12-30T12:00:00Z'}
  }));
  render(<ExaminationReport id="scan1" open={vi.fn()}/>);
  const link=await screen.findByRole('link',{name:'View checked copy'});
  expect(link).toHaveAttribute('href','?examination=scan2');
  expect(link.compareDocumentPosition(screen.getByRole('region',{name:'Review scope'})) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('CHANGELOG.md')).toBeVisible();
  expect(screen.queryByRole('button',{name:'Review tested fix'})).toBeNull();
  expect(screen.queryByText('Approve and fix')).toBeNull();
});
it('separates an unapplied change from manual work and shows the exact destination',async()=>{
  const item={...report.problems[0],id:'p2',title:'There is no list of changes',
    preview:{status:'ready',file:'CHANGELOG.md',content:'# Log'},
    repair:{plan_id:'one',verified:true,diff:'+ create CHANGELOG.md (1 lines)\n\n# Log',retest:'Check'}};
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...report,problems:[item,report.problems[0]]}));
  render(<ExaminationReport id="scan1" open={vi.fn()}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Review fixes'}));
  expect(screen.getByText('Awaiting approval')).toBeVisible();
  expect(screen.getByText('Create CHANGELOG.md')).toBeVisible();
  expect(screen.getByText('1 finding needs manual work')).toBeVisible();
  expect(screen.getByText('/apps/one-mtool-fixes')).toBeVisible();
  expect(screen.getByRole('radio',{name:/In a new copy/})).toBeChecked();
  expect(screen.getByRole('radio',{name:/In my project/})).toHaveAccessibleName(/Mtool changes \/apps\/one\b/);
});
it('lets the user inspect completion, scope and verdict from the report header',async()=>{
 vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...report,verdict:'needs_work'}));
 render(<ExaminationReport id="scan1" open={vi.fn()}/>);
 const done=await screen.findByRole('button',{name:'finished'});
 fireEvent.click(done);
 expect(screen.getByRole('link',{name:'See analysis steps'})).toHaveAttribute('href','#steps');
 fireEvent.click(screen.getByRole('button',{name:'Source review'}));
 expect(screen.getByText(/Only source files were reviewed/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'needs work'}));
 expect(screen.getByRole('link',{name:'Go to findings'})).toHaveAttribute('href','#findings');
 expect(done).toHaveAttribute('aria-expanded','false');
})
it('offers one stable fix control through refreshes and points to the correct investigation',async()=>{
 const full={...report,sourceReceipt:{read:['file.js'],seen:1,excluded:0,limited:false}};
 vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json(full));
 const view=render(<ExaminationReport id="scan1" open={vi.fn()}/>);
 await screen.findByText('Read source');
 view.rerender(<ExaminationReport id="scan1" open={vi.fn()}/>);
 view.rerender(<ExaminationReport id="scan1" open={vi.fn()}/>);
 expect(screen.getAllByRole('button',{name:'Review fixes'})).toHaveLength(1);
 expect(screen.getByRole('link',{name:'Investigate findings'})).toHaveAttribute('href','?investigation&source=%3Fexamination%3Dscan1');
})
it('shows one manual finding with a focused theme fix and a way to test it',async()=>{
 const problem={...report.problems[0],id:'p2',title:'An error is caught and thrown away',area:'reliability',severity:'warning',
   why:'The failure leaves no trace.',fix:'Handle the error, log it, or write in a comment why it may be ignored.',
   place:{file:'public/app.js',line:23,first_line:22,lines:['applyTheme(next);','try { localStorage.setItem("mode", next); } catch {}']},
   more_places:[{file:'public/app.js',line:434}]};
 vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...report,problems:[{...report.problems[0],fix:'First fix'},problem]}));
 render(<ExaminationReport id="scan1" open={vi.fn()}/>);
 const target=await screen.findByText(problem.title,{selector:'summary strong'});
 const article=target.closest('article')!;
 fireEvent.click(article.querySelector('summary')!);
 fireEvent.click(article.querySelector('button.fix-open')!);
 fireEvent.click(screen.getByRole('button',{name:'More help'}));
 const picker=await screen.findByRole('combobox',{name:'Choose a manual finding'});
 expect(picker).toHaveValue('p2');
 const row=document.getElementById('repair-p2')!;
 expect(row).toBeVisible();
 expect(document.getElementById('repair-p1')).not.toBeVisible();
 expect(row).toHaveTextContent('Tell users if their theme could not be saved');
 expect(row).not.toHaveTextContent('The failure leaves no trace');
 expect(row.querySelector('a')?.href).toContain('app.js:23');
 fireEvent.click(screen.getByText('Show code example'));
 expect(screen.getByText(/notify\("Theme changed/)).toBeVisible();
 expect(row).toHaveTextContent('Block site storage');
 fireEvent.change(picker,{target:{value:'p1'}});
 expect(document.getElementById('repair-p1')).toBeVisible();
 expect(row).not.toBeVisible();
});

it('distinguishes adding a README starter from proving its instructions work',async()=>{
 const item={...report.problems[0],title:'The project has no README',
   preview:{status:'ready',file:'README.md',content:'# Project'},
   repair:{plan_id:'r1',verified:true,diff:'+ create README.md (1 lines)\n\n# Project',retest:'Delivery check'}};
 vi.spyOn(globalThis,'fetch').mockImplementation(async (_,init)=>Response.json(init?.method==='POST'
   ? {applied:{status:'applied',folder:'/apps/copy',message:'Added.'}}:{...report,problems:[item]}));
 render(<ExaminationReport id="scan1" open={vi.fn()}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Fix this'}));
 expect(screen.getByText(/Add real setup commands/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Approve and fix'}));
 expect(await screen.findByText('Starter created. The delivery check passed for this file.')).toBeVisible();
 expect(screen.queryByText(/^Fixed\./)).toBeNull();
});

it('only shows functional success for a named passing check',async()=>{
 const {Outcome}=await import('../src/FixIt');
 const view=render(<Outcome/>);
 expect(screen.getByText(/Functionality unverified/)).toBeVisible();
 view.rerender(<Outcome proof={{status:'verified',checks:[],message:''}}/>);
 expect(screen.getByText(/Functionality unverified/)).toBeVisible();
 view.rerender(<Outcome proof={{status:'failed',checks:['theme_warning'],message:''}}/>);
 expect(screen.getByText(/Behavior check failed/)).toBeVisible();
 view.rerender(<Outcome proof={{status:'verified',checks:['theme_warning'],message:''}}/>);
 expect(screen.getByText(/Behavior verified · theme_warning/)).toBeVisible();
});
