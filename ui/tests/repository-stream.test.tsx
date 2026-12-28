import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {RepositorySetup} from '../src/RepositorySetup';
import {EventStream} from './setup';

it('streams replay-safe repository steps and confirms the final server state',async()=>{
  let finished = false;
  vi.spyOn(globalThis,'fetch').mockImplementation(async (_,init)=>Response.json(
    init?.method === 'POST' ? {review_id:'stream1'} : {
      review_id:'stream1', project:'org/repo', areas:[], problems:[], experts:[], limits:[],
      status:finished?'finished':'running',summary:finished?'Report complete':'In progress'
    }));
  render(<RepositorySetup/>);
  fireEvent.change(screen.getByLabelText('GitHub repository'),{target:{value:'https://github.com/org/repo'}});
  fireEvent.click(screen.getByText('Check repository'));
  const log=await screen.findByRole('log');
  const stream=await waitFor(()=>{
    const active=EventStream.instances.find(s=>s.url==='/api/health-reviews/stream1/events' && !s.close.mock.calls.length);
    expect(active?.onmessage).toBeTypeOf('function');
    return active!;
  });
  const send=(step:string,type='progress')=>act(()=>stream.onmessage?.({data:JSON.stringify({type,step,at:new Date(1000).toISOString()})}));
  send('Copying org/repo');
  send('Copying org/repo');
  send('Reading files');
  expect(within(log).getAllByText('Copying org/repo')).toHaveLength(1);
  expect(within(log).getByText('Reading files')).toBeVisible();
  expect(screen.getByText('Check repository')).toBeDisabled();
  act(()=>stream.onerror?.());
  expect(screen.getByText(/stream interrupted/i)).toBeVisible();
  finished=true;
  send('Done','done');
  expect(await screen.findByText('Report complete')).toBeVisible();
  expect(stream.close).toHaveBeenCalled();
  expect(screen.getByText('Check repository')).toBeEnabled();
});

it('unlocks the form when a started report no longer exists, without starting another review',async()=>{
  const api=vi.spyOn(globalThis,'fetch').mockImplementation(async (_,init)=>init?.method === 'POST'
    ? Response.json({review_id:'gone'})
    : Response.json({error:{code:'not_found',message:'Report not found'}},{status:404}));
  render(<RepositorySetup/>);
  fireEvent.change(screen.getByLabelText('GitHub repository'),{target:{value:'https://github.com/org/repo'}});
  fireEvent.click(screen.getByText('Check repository'));
  expect(await screen.findByText(/report is no longer available/i)).toBeVisible();
  expect(screen.getByText('Check repository')).toBeEnabled();
  expect(screen.getByLabelText('GitHub repository')).toBeEnabled();
  expect(screen.queryByText('Open repository report')).toBeNull();
  expect(EventStream.instances.at(-1)?.close).toHaveBeenCalled();
  expect(api).toHaveBeenCalledTimes(2);
});
