import {render,screen} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import {SavedReview} from '../src/SavedReview';
afterEach(()=>vi.unstubAllGlobals());
it('refreshes a running report even when live events are unavailable',async()=>{
 const review={review_id:'r1',project:'repo',status:'running',summary:'Checking files',areas:[],problems:[],limits:[],experts:[]};
 const api=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...review,status:api.mock.calls.length>1?'finished':'running',summary:api.mock.calls.length>1?'Review complete':'Checking files'}));
 vi.stubGlobal('EventSource', undefined);
 render(<SavedReview id="r1"/>);
 await screen.findByRole('status');
 await screen.findByText('Review complete',{}, {timeout:4000});
 expect(api.mock.calls.length).toBeGreaterThan(1);
});


