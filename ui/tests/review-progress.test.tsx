import {render,screen} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {SavedReview} from '../src/SavedReview';
it('refreshes an unfinished review until the backend finishes',async()=>{
 const review={review_id:'r1',project:'repo',status:'running',summary:'Checking files',areas:[],problems:[],limits:[],experts:[]};
 const api=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({...review,status:api.mock.calls.length>1?'finished':'running',summary:api.mock.calls.length>1?'Review complete':'Checking files'}));
 vi.stubGlobal('EventSource', class { close(){} });
 render(<SavedReview id="r1"/>);
 await screen.findByText('Checking files');
 await screen.findByText('Review complete',{}, {timeout:4000});
 expect(api.mock.calls.length).toBeGreaterThan(1);
});

