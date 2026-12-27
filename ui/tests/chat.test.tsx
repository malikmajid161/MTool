import {fireEvent,render,screen} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ReportChat} from '../src/ReportChat';

it('keeps report search local and cites only matching findings', async()=>{
  const get=vi.spyOn(globalThis,'fetch').mockImplementation(async url=>Response.json(
    String(url).endsWith('/r1') ? {review_id:'r1',problems:[{id:'p1',title:'Missing route',area:'api',why:'Cannot load',fix:'Register the route'}]}
      : String(url).endsWith('reviews') ? [{review_id:'r1',project:'example',status:'finished'}] : []));
  render(<ReportChat/>);
  const field=await screen.findByRole('searchbox');
  fireEvent.change(field,{target:{value:'route'}});
  fireEvent.click(screen.getByRole('button',{name:'Search'}));
  expect(await screen.findByRole('link',{name:/Missing route/})).toHaveAttribute('href','?review=r1#finding-p1');
  fireEvent.change(field,{target:{value:'unknown'}});
  fireEvent.click(screen.getByRole('button',{name:'Search'}));
  expect(screen.getByText(/No matching findings/)).toBeVisible();
  expect(get.mock.calls.every(([,opts])=>!opts?.method || opts.method==='GET')).toBe(true);
});
