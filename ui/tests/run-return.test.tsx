import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Header } from '../src/Header';
import { RepositorySetup } from '../src/RepositorySetup';
import { EventStream } from './setup';

afterEach(() => {
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

it('returns to the original review after leaving Projects and confirms completion without a second POST', async () => {
  let finished = false;
  const api = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => Response.json(
    init?.method === 'POST' ? {review_id:'r17'} : {
      review_id:'r17', status:finished?'finished':'running', project:'owner/project',
      areas:[], problems:[], experts:[], limits:[], summary:'Review'
    }));
  history.replaceState(null, '', '?projects');
  const page = render(<RepositorySetup/>);
  fireEvent.change(screen.getByLabelText('GitHub repository'), {target:{value:'https://github.com/owner/project'}});
  fireEvent.click(screen.getByText('Check repository'));
  await screen.findByText('Review running');
  page.unmount();
  history.replaceState(null, '', '/');
  render(<Header/>);
  const banner = within(await screen.findByRole('region', {name:'Recent run'}));
  expect(await banner.findByText('Running')).toBeVisible();
  expect(banner.getByRole('link', {name:'View progress'})).toHaveAttribute('href','?review=r17');
  finished = true;
  const stream = await waitFor(() => {
    const s = EventStream.instances.find(s => !s.close.mock.calls.length && s.url === '/api/health-reviews/r17/events');
    expect(s?.onmessage).toBeTypeOf('function');
    return s!;
  });
  act(() => stream.onmessage?.({data:'{"type":"done"}'}));
  expect(await banner.findByText('Finished')).toBeVisible();
  expect(banner.getByRole('link', {name:'Open report'})).toHaveAttribute('href','?review=r17');
  fireEvent.click(banner.getByRole('button', {name:'Dismiss shortcut'}));
  expect(screen.queryByRole('region', {name:'Recent run'})).toBeNull();
  expect(api.mock.calls.filter(([,o]) => o?.method === 'POST')).toHaveLength(1);
});

it('restores a website shortcut from the back-forward cache and never claims an offline check is running', async () => {
  const api = vi.spyOn(globalThis,'fetch').mockRejectedValueOnce(new Error('network'));
  render(<Header/>);
  sessionStorage.setItem('mtool:last-run', 'site:s20');
  fireEvent(window, new PageTransitionEvent('pageshow', {persisted:true}));
  const banner = within(await screen.findByRole('region', {name:'Recent run'}));
  expect(await banner.findByText('Status unavailable')).toBeVisible();
  expect(banner.getByRole('link')).toHaveAttribute('href','?site=s20');
  expect(api.mock.calls[0][0]).toBe('/api/site-checks/s20');
});

it('rechecks on Back and rejects stale, mismatched and unsafe references', async () => {
  const api = vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({examination_id:'wrong',status:'running'}));
  sessionStorage.setItem('mtool:last-run','examination:e2');
  history.replaceState(null, '', '?examination=e2');
  render(<Header/>);
  expect(api).not.toHaveBeenCalled();
  history.replaceState(null, '', '?projects');
  fireEvent.popState(window);
  await screen.findByText('Status unavailable');
  expect(screen.queryByText('Running')).toBeNull();
  for (const bad of ['__proto__:ok','site:../bad','review:abc?x=1','fake:e2']) {
    sessionStorage.setItem('mtool:last-run', bad);
    fireEvent.popState(window);
    expect(screen.queryByRole('region', {name:'Recent run'})).toBeNull();
  }
  expect(api).toHaveBeenCalledTimes(1);
});

it('keeps a running verification reachable after the investigation itself finishes', async () => {
  vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({
    investigation_id:'i1',status:'finished',ai:{status:'off'},proposals:[{status:'running'}]
  }));
  sessionStorage.setItem('mtool:last-run','investigation:i1');
  render(<Header/>);
  expect(await screen.findByText('Running')).toBeVisible();
  expect(screen.getByRole('link',{name:'View progress'})).toHaveAttribute('href','?investigation=i1');
});

it('shares the inline review stream and restores the shortcut when leaving the tab', async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async (_,init)=>Response.json(init?.method === 'POST'
    ? {review_id:'r51'} : {review_id:'r51',status:'running',project:'a/b',areas:[],problems:[],experts:[],limits:[],summary:'Working'}));
  render(<Header/>);
  const page=render(<RepositorySetup/>);
  fireEvent.change(screen.getByLabelText('GitHub repository'), {target:{value:'https://github.com/a/b'}});
  fireEvent.click(screen.getByText('Check repository'));
  await screen.findByText('Review running');
  expect(screen.queryByRole('region',{name:'Recent run'})).toBeNull();
  expect(EventStream.instances).toHaveLength(1);
  page.unmount();
  await screen.findByRole('link',{name:'View progress'});
  expect(EventStream.instances.filter(s => !s.close.mock.calls.length)).toHaveLength(1);
});
