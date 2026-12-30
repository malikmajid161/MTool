import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, expect, test, vi} from 'vitest';
import {Recipes} from '../src/Recipes';

afterEach(()=>vi.unstubAllGlobals());
const recipe={schema_version:1,recipe_id:'price-check',name:'Price check',created_at:'2026-12-23',investigation_id:'i1',rule_statement:'Saved total equals expected total',cases:[{label:'Coupon and quantity',role:'failing',inputs:{quantity:2},expected:{total:10}}],status:'draft',proof:null};
function backend(items: unknown[]=[recipe]) {
  const fetch=vi.fn(async (url: string, init?: RequestInit)=>({ok:true,json:async()=>url==='/api/project'?{name:'Owned shop',folder:'C:/shop',builds:[{id:'fixed',label:'Fixed build'}]}:init?.method==='POST'?{recipe_id:'price-check',build:'fixed',status:'inconclusive',message:'One case could not be judged',started_at:'2026-12-23',finished_at:'2026-12-23',cases:[{label:'Coupon and quantity',role:'failing',inputs:{quantity:2},results:[],outcome:'not_evaluated',message:'Database unavailable'}]}:items}));
  vi.stubGlobal('fetch',fetch);return fetch;
}
test('shows saved draft cases without running code and requires a build choice',async()=>{
  const fetch=backend();render(<Recipes/>);
  expect(await screen.findByText('Seen failing only')).toBeInTheDocument();
  expect(screen.getByText('Coupon and quantity')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Run recipe'})).toBeDisabled();
  expect(fetch.mock.calls.every(call=>!call[1]?.method)).toBe(true);
  fireEvent.change(screen.getByLabelText('Build'),{target:{value:'fixed'}});
  fireEvent.click(screen.getByRole('button',{name:'Run recipe'}));
  expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
  expect(screen.getByText(/not_evaluated/)).toBeInTheDocument();
  await waitFor(()=>expect(fetch).toHaveBeenCalledWith('/api/recipes/price-check/runs',expect.objectContaining({body:JSON.stringify({build:'fixed'})})));
});
test('renders both backend proof statements for a verified recipe',async()=>{
  backend([{...recipe,status:'verified',proof:{failed_on:'Original build',passed_on:'Changed build'}}]);render(<Recipes/>);
  expect(await screen.findByText('Original build')).toBeInTheDocument();
  expect(screen.getByText('Changed build')).toBeInTheDocument();
});
test('explains an empty library and exposes a retry on load errors',async()=>{
  const fetch=backend([]);render(<Recipes/>);
  expect(await screen.findByText('No saved recipes yet.')).toBeInTheDocument();
  fetch.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button',{name:'Refresh recipes'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach');
  fireEvent.click(screen.getByRole('button',{name:'Refresh recipes'}));
  expect(await screen.findByText('No saved recipes yet.')).toBeInTheDocument();
});
test('remembers build recipe outcomes across reload without captured data',async()=>{
  localStorage.clear();
  backend();const view=render(<Recipes/>);
  fireEvent.change(await screen.findByLabelText('Build'),{target:{value:'fixed'}});
  fireEvent.click(screen.getByRole('button',{name:'Run recipe'}));
  await screen.findByText('Database unavailable');
  view.unmount();
  render(<Recipes/>);
  expect(await screen.findByText('fixed · inconclusive')).toBeVisible();
  expect(JSON.stringify(localStorage)).not.toContain('Database unavailable');
  localStorage.clear();
});
