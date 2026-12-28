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
  await waitFor(()=>expect(EventStream.instances.length).toBeGreaterThan(0));
  const stream=EventStream.instances.at(-1)!;
  expect(stream.url).toBe('/api/health-reviews/stream1/events');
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
