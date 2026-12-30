import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {latest} from '../src/latest';
import {Story} from '../src/Story';

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
const own={name:'Owned shop',builds:[]},demo={name:'Demo shop',builds:[{id:'buggy'}]};
function serve(answers:Record<string,unknown>){
  const fetch=vi.fn(async(url:string)=>url in answers?{ok:true,json:async()=>answers[url]}:{ok:false,status:404,json:async()=>({error:{code:'not_found',message:'No such address'}})});
  vi.stubGlobal('fetch',fetch);return fetch;
}
const open=(name:string)=>fireEvent.click(screen.getByRole('tab',{name}));
const exam={examination_id:'e1',project:'learnai',status:'finished',summary:'1 problem, 1 warning',started_at:'2026-12-30T10:00:00Z',
  problems:[{id:'p1',area:'database',severity:'problem',title:'A value is written into the text of a query',why:'SQL injection',place:{file:'a.js',line:3}},{id:'p2',area:'security',severity:'warning',title:'Not real',why:'',place:null,verification:{verdict:'false-alarm'}},{id:'p3',area:'documents',severity:'warning',title:'No README',why:'',place:null}],
  steps:[{name:'Attacks on the service',status:'skipped'}]};

it('answers what to do for every task: three steps, a start link and the real state',async()=>{
  serve({'/api/workspace':{folders:[]},'/api/project':own,'/api/examinations':[],'/api/site-checks':[],'/api/checks':[],'/api/investigations':[],'/api/recipes':[],'/api/toolbox':[]});
  render(<Story/>);
  for(const tab of screen.getAllByRole('tab')){
    fireEvent.click(tab);
    const panel=within(screen.getByRole('tabpanel',{name:tab.textContent!}));
    expect(within(panel.getAllByRole('list')[0]).getAllByRole('listitem')).toHaveLength(3);
    expect(panel.getAllByRole('link')).toHaveLength(1);
    expect(await panel.findByText(/No result yet/)).toBeVisible();
  }
});
it('shows the newest saved result with its own numbers and link',async()=>{
  serve({'/api/workspace':{folders:[]},'/api/project':own,'/api/checks':[{check_id:'old',status:'finished',started_at:'2026-12-01T00:00:00Z'},{check_id:'c2',build:'buggy',status:'finished',summary:'Rule broken',started_at:'2026-12-30T00:00:00Z'}],'/api/checks/c2':{violation:{left:7,right:9,left_label:'api total',right_label:'database total'}}});
  render(<Story/>);open('Find where data goes wrong');
  expect(await screen.findByRole('img',{name:'api total 7 does not equal database total 9'})).toBeVisible();
  expect(screen.getByRole('link',{name:/Open the trace/})).toHaveAttribute('href','?check=c2');
});
it('says when results could not be loaded and lets the visitor try again',async()=>{
  const fetch=serve({});render(<Story/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your results.');
  const before=fetch.mock.calls.length;
  fireEvent.click(screen.getByRole('button',{name:'Try again'}));
  await waitFor(()=>expect(fetch.mock.calls.length).toBeGreaterThan(before));
});
it('counts security findings without false alarms and names what did not run',async()=>{
  serve({'/api/examinations':[exam],'/api/examinations/e1':exam});
  const r=await latest('security');
  expect(r?.text).toBe('1 security finding in the last check.');
  expect(r?.lines).toEqual([{text:'A value is written into the text of a query',place:'a.js:3',tone:'bad'},{text:'Not run: Attacks on the service'}]);
  expect((await latest('review'))?.facts).toEqual([['Problems',1],['Warnings',2],['Notes',0]]);
});
it('does not present the bundled demo as the work of the visitor',async()=>{
  serve({'/api/project':demo,'/api/checks':[{check_id:'c1',status:'finished',started_at:'2026-12-30T00:00:00Z'}]});
  expect(await latest('trace')).toBeNull();
});
it('moves between tasks by keyboard and never by itself',()=>{
  vi.useFakeTimers();serve({});
  render(<Story/>);
  const first=screen.getByRole('tab',{name:'Keep my project checked'});
  act(()=>{vi.advanceTimersByTime(60000)});
  expect(first).toHaveAttribute('aria-selected','true');
  first.focus();
  fireEvent.keyDown(first,{key:'End'});
  expect(screen.getByRole('tab',{name:'Run one tool'})).toHaveFocus();
  fireEvent.keyDown(document.activeElement!,{key:'ArrowDown'});
  expect(first).toHaveFocus();
});
