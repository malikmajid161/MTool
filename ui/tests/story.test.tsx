import {act,fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import health from '../../contracts/examples/health-self.json';
import tools from '../../contracts/examples/tool-list.json';
import plan from '../../contracts/examples/investigation-plan.json';
import {CASES,ROLES,Story,TOOLS} from '../src/Story';

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
const open=(name:string)=>fireEvent.click(screen.getByRole('tab',{name}));

it('shows the same roles and results as the recorded review',()=>{
  const status={no_concern:'ok',concerns:'concern',not_applicable:'na'} as Record<string,string>;
  expect(ROLES).toEqual((health.experts as {role:string;status:string}[]).map(e=>[expect.any(String),status[e.status]??'na']));
  expect(ROLES).toHaveLength(32);
});
it('names only tools that the toolbox has',()=>{
  const names=JSON.stringify(tools);
  for(const tool of TOOLS)expect(names).toContain(tool);
  expect(new Set(TOOLS).size).toBe(30);
});
it('uses the cases of the recorded fix verification',()=>{
  const labels=new Set(plan.proposals.flatMap(p=>p.verification?.phases.flatMap(phase=>phase.cases.map(c=>c.label))??[]));
  for(const item of CASES)expect(labels).toContain(item.name+' '+item.coupon);
});
it('moves between chapters by keyboard and links to the matching screen',()=>{
  render(<Story/>);
  const first=screen.getByRole('tab',{name:'Connect'});
  first.focus();
  fireEvent.keyDown(first,{key:'ArrowRight'});
  expect(screen.getByRole('tab',{name:'Website'})).toHaveFocus();
  fireEvent.keyDown(document.activeElement!,{key:'End'});
  expect(screen.getByRole('tab',{name:'Toolbox'})).toHaveAttribute('aria-selected','true');
  expect(screen.getByRole('link',{name:/Browse the toolbox/})).toHaveAttribute('href','?tools');
  fireEvent.keyDown(document.activeElement!,{key:'ArrowRight'});
  expect(first).toHaveFocus();
});
it('lets a visitor add files and see the second check',()=>{
  render(<Story/>);
  expect(screen.queryByText(/checked again by itself/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Add 5 files'}));
  expect(screen.getByText(/checked again by itself/)).toBeVisible();
});
it('breaks the rule only for the orders that broke it',()=>{
  render(<Story/>);open('Trace');
  expect(screen.getByRole('img',{name:'API 900 does not equal Database 950.00'})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Fewer'}));
  expect(screen.getByRole('img',{name:'API 450 equals Database 450.00'})).toBeVisible();
  expect(screen.getByRole('button',{name:'Fewer'})).toBeDisabled();
});
it('catches the shortcut and verifies the real fix',()=>{
  render(<Story/>);open('Fix');
  const panel=within(screen.getByRole('tabpanel'));
  expect(panel.getByText(/breaks 2 other orders/)).toBeVisible();
  fireEvent.click(panel.getByRole('button',{name:'Correct the formula'}));
  expect(panel.getByText(/5 of 5 pass/)).toBeVisible();
  expect(panel.queryByText(/other orders/)).toBeNull();
});
it('plays only while visible, and stops when the visitor takes over',()=>{
  vi.useFakeTimers();
  let seen:(entries:{isIntersecting:boolean}[])=>void=()=>{};
  vi.stubGlobal('IntersectionObserver',class{constructor(run:typeof seen){seen=run}observe(){}disconnect(){}});
  const media=vi.spyOn(window,'matchMedia').mockImplementation(query=>({matches:query.includes('no-preference'),addEventListener(){},removeEventListener(){}}) as unknown as MediaQueryList);
  render(<Story/>);
  act(()=>{vi.advanceTimersByTime(20000)});
  expect(screen.getByRole('tab',{name:'Connect'})).toHaveAttribute('aria-selected','true');
  act(()=>seen([{isIntersecting:true}]));
  act(()=>{vi.advanceTimersByTime(8000)});
  expect(screen.getByRole('tab',{name:'Website'})).toHaveAttribute('aria-selected','true');
  open('Review');
  act(()=>{vi.advanceTimersByTime(20000)});
  expect(screen.getByRole('tab',{name:'Review'})).toHaveAttribute('aria-selected','true');
  expect(screen.getByRole('button',{name:'Play the tour'})).toBeVisible();
  media.mockRestore();
});
it('does not start by itself when reduced motion is requested',()=>{
  render(<Story/>);
  expect(screen.getByRole('button',{name:'Play the tour'})).toBeVisible();
});
