import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Jump,match,savedWork,type Entry} from '../src/Jump';

beforeEach(()=>{
  HTMLDialogElement.prototype.showModal=function(){this.open=true};
  HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new Event('close'))};
});
afterEach(()=>vi.unstubAllGlobals());
const data:Record<string,unknown>={
  '/api/project':{name:'Owned shop',builds:[]},
  '/api/workspace':{folders:[{folder:'C:/work/learnai',project:'learnai',examination_id:'e1'}]},
  '/api/examinations':[{examination_id:'e1',folder:'C:/work/learnai',project:'learnai',status:'finished',verdict:'needs_work',summary:'',started_at:'2026-12-30T10:00:00Z'},{examination_id:'../bad',project:'unsafe',status:'finished',started_at:''}],
  '/api/site-checks':[{site_check_id:'s1',url:'https://example.com/',status:'finished',started_at:'2026-12-30T10:00:00Z'}],
  '/api/checks':[{check_id:'c1',build:'buggy',status:'finished',verdict:'VIOLATION',started_at:'2026-12-30T10:00:00Z'}],
  '/api/investigations':[],
};
const serve=(over:Record<string,unknown>={})=>vi.stubGlobal('fetch',vi.fn(async(url:string)=>{const body={...data,...over}[url];if(body instanceof Error)throw body;return {ok:true,json:async()=>body}}));
const pages:Entry[]=[{id:'p',group:'Go to',title:'Projects',href:'?projects'},{id:'r',group:'Go to',title:'Recipes',href:'?recipes'}];

it('opens with Ctrl+K, finds saved work and runs an action with Enter',async()=>{
  serve();const run=vi.fn();
  render(<Jump places={[...pages,{id:'dark',group:'Actions',title:'Use the dark theme',run}]}/>);
  fireEvent.keyDown(window,{key:'k',ctrlKey:true});
  const field=screen.getByRole('combobox',{name:'Search pages and saved work'});
  expect(await screen.findByRole('option',{name:/example\.com/})).toBeInTheDocument();
  fireEvent.change(field,{target:{value:'learnai'}});
  const found=screen.getAllByRole('option');
  expect(found).toHaveLength(2);
  expect(found[0]).toHaveAttribute('aria-selected','true');
  expect(field).toHaveAttribute('aria-activedescendant',found[0].id);
  fireEvent.keyDown(field,{key:'ArrowDown'});
  expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected','true');
  fireEvent.change(field,{target:{value:'dark'}});
  fireEvent.keyDown(field,{key:'Enter'});
  expect(run).toHaveBeenCalledOnce();
  expect(screen.queryByRole('combobox')).toBeNull();
});
it('says when nothing matches and when a list could not load',async()=>{
  serve({'/api/site-checks':new Error('offline')});
  render(<Jump places={pages}/>);
  fireEvent.click(screen.getByRole('button',{name:/^Search/}));
  await screen.findByText('Some saved work could not be loaded.');
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'zzz'}});
  expect(screen.getByRole('status')).toHaveTextContent('Nothing matches “zzz”.');
  expect(within(screen.getByRole('listbox')).queryAllByRole('option')).toHaveLength(0);
});
it('does not offer unsafe addresses or the traces of the bundled demo',async()=>{
  serve({'/api/project':{name:'Demo shop',builds:[{id:'buggy'}]}});
  const {entries,failed}=await savedWork();
  expect(failed).toBe(0);
  expect(entries.map(e=>e.id)).toEqual(['folder:C:/work/learnai','exam:e1','site:s1']);
});
it('shows every page but only the latest saved work before a search',()=>{
  const many=Array.from({length:12},(_,i):Entry=>({id:String(i),group:'Traces',title:'buggy '+i}));
  expect(match([...pages,...many],'')).toHaveLength(5);
  expect(match([...pages,...many],'buggy 11').map(e=>e.id)).toEqual(['11']);
});
it('leaves the shortcut to another open dialog',async()=>{
  serve();render(<><dialog open/><Jump places={pages}/></>);
  fireEvent.keyDown(window,{key:'k',ctrlKey:true});
  await waitFor(()=>expect(screen.queryByRole('combobox')).toBeNull());
});
