import {fireEvent,render,screen} from '@testing-library/react';
import {afterEach,test,expect,vi} from 'vitest';
import {InvestigationList} from '../src/InvestigationView';

afterEach(()=>{vi.unstubAllGlobals();localStorage.clear()});
function mockServer(){
 const data:Record<string,unknown>={
  '/api/project':{name:'Demo shop',builds:[{id:'buggy'}]},
  '/api/examinations':[],
  '/api/health-reviews':[{review_id:'r1',project:'org/app',started_at:'2026-12-30',status:'finished'}],
  '/api/health-reviews/r1':{review_id:'r1',problems:[
    {id:'h1',severity:'warning',title:'Ignored exception',why:'Failure disappears',fix:'Log it',place:{file:'app.js',line:23,first_line:23,lines:['catch {}']},verification:{verdict:'confirmed',reason:'Empty catch'}},
    {id:'h2',severity:'note',title:'Missing file',why:'No docs',fix:'Create file'}]},
 };
 const fetch=vi.fn(async(url:string,_init?:RequestInit)=>({ok:true,json:async()=>data[url]??[]}));
 vi.stubGlobal('fetch',fetch);return {data,fetch};
}
test('investigate real saved findings by file and open the matching report without running code',async()=>{
 const {fetch}=mockServer();render(<InvestigationList/>);
 expect(await screen.findByText('Failure disappears')).toBeVisible();
 expect(screen.getByText('Empty catch')).toBeVisible();
 expect(screen.getByText('app.js:23',{selector:'code'}).closest('a')).toHaveAttribute('href','https://github.com/org/app/blob/HEAD/app.js#L23');
 fireEvent.click(screen.getByRole('button',{name:/Missing file/}));
 expect(screen.getByRole('link',{name:'Open finding'})).toHaveAttribute('href','?review=r1#finding-h2');
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'app.js'}});
 expect(screen.getByText('Log it')).toBeVisible();
 expect(fetch.mock.calls.every(c=>!c[1]?.method)).toBe(true);
});
import {Recipes} from '../src/Recipes';
test('save a repeatable source check without running a build or storing a path',async()=>{
 const {fetch,data}=mockServer();
 data['/api/recipes']=[];
 const view=render(<Recipes/>);
 fireEvent.click(await screen.findByRole('button',{name:'Save recipe'}));
 expect(fetch.mock.calls.every(c=>!c[1]?.method)).toBe(true);
 view.unmount();
 render(<Recipes/>);
 expect(await screen.findByRole('heading',{name:'Saved source recipes'})).toBeVisible();
 expect(JSON.stringify(localStorage)).not.toContain('org/app');
 data['/api/health-reviews']={review_id:'newrun'};
 fireEvent.click(await screen.findByRole('button',{name:'Run source check'}));
 expect(await screen.findByRole('link',{name:'Follow this run'})).toHaveAttribute('href','?review=newrun');
 expect(fetch).toHaveBeenCalledWith('/api/health-reviews',expect.objectContaining({body:JSON.stringify({repository:'https://github.com/org/app',allow_runs:false})}));
});
import {ReportHistory} from '../src/ReportHistory';
test('report history stays cleared across reloads, keeps active and new checks and can be restored',async()=>{
 const {data,fetch}=mockServer();
 const rows=data['/api/health-reviews'] as Record<string,string>[];
 rows.push({...rows[0],review_id:'active',status:'running',project:'org/live'});
 const view=render(<ReportHistory/>);
 await screen.findByText('org/app');
 fireEvent.click(screen.getByRole('button',{name:'Clear history'}));
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
 expect(screen.getByText('org/app')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Clear history'}));
 fireEvent.click(screen.getByRole('button',{name:'Confirm clear'}));
 expect(screen.queryByText('org/app')).toBeNull();
 expect(screen.getByText('org/live')).toBeVisible();
 view.unmount();
 rows.push({...rows[0],review_id:'fresh',project:'org/new'});
 render(<ReportHistory/>);
 expect(await screen.findByText('org/new')).toBeVisible();
 expect(screen.queryByText('org/app')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Restore history'}));
 expect(await screen.findByText('org/app')).toBeVisible();
 expect(fetch.mock.calls.every(c=>!c[1]?.method)).toBe(true);
});
