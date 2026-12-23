import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {Cleanup} from '../src/Cleanup';
it('only moves the exact item after explicit approval',async()=>{
 const api=vi.spyOn(globalThis,'fetch').mockImplementation(async(url)=>Response.json(String(url).endsWith('/plan')?{plan_id:'p1',note:'Review',candidates:[{path:'old.log',why:'log',bytes:12,age_days:4,protected:false}]}:String(url).endsWith('/apply')?{moved:['old.log'],skipped:[]}:{trash:[]}));
 render(<Cleanup folder="/work"/>);
 fireEvent.click(screen.getByText('Review cleanup'));
 await screen.findByText('old.log');
 expect(api.mock.calls.some(c=>String(c[0]).endsWith('/apply'))).toBe(false);
 fireEvent.click(screen.getByText('Approve move to trash'));
 await screen.findByText('Moved to trash: old.log');
 const call=api.mock.calls.find(c=>String(c[0]).endsWith('/apply'))!;
 expect(JSON.parse(call[1]!.body as string)).toEqual({folder:'/work',plan_id:'p1',paths:['old.log']});
});
