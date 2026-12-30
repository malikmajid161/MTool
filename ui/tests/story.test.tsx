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
it('answers what to do for every task: steps, one start link and a labelled example',()=>{
  render(<Story/>);
  expect(screen.getByRole('heading',{name:'What do you want to do?'})).toBeVisible();
  for(const tab of screen.getAllByRole('tab')){
    fireEvent.click(tab);
    const panel=within(screen.getByRole('tabpanel',{name:tab.textContent!}));
    expect(within(panel.getAllByRole('list')[0]).getAllByRole('listitem')).toHaveLength(3);
    expect(panel.getAllByRole('link')).toHaveLength(1);
    expect(panel.getByText('Example')).toBeVisible();
    expect(panel.getByText(/This is not your project/)).toBeVisible();
  }
});
it('moves between tasks by keyboard and links to the matching screen',()=>{
  render(<Story/>);
  const first=screen.getByRole('tab',{name:'Keep my project checked'});
  first.focus();
  fireEvent.keyDown(first,{key:'ArrowDown'});
  expect(screen.getByRole('tab',{name:'Check my website'})).toHaveFocus();
  fireEvent.keyDown(document.activeElement!,{key:'End'});
  expect(screen.getByRole('tab',{name:'Run one tool'})).toHaveAttribute('aria-selected','true');
  expect(screen.getByRole('link',{name:/Open the toolbox/})).toHaveAttribute('href','?tools');
  fireEvent.keyDown(document.activeElement!,{key:'ArrowDown'});
  expect(first).toHaveFocus();
});
it('lets a visitor add files, see the second check and start over',()=>{
  render(<Story/>);
  expect(screen.queryByText(/checked again by itself/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Try it: add 5 files'}));
  expect(screen.getByText(/checked again by itself/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Start over'}));
  expect(screen.queryByText(/checked again by itself/)).toBeNull();
});
it('breaks the rule only for the orders that broke it',()=>{
  render(<Story/>);open('Find where data goes wrong');
  expect(screen.getByRole('img',{name:'API 900 does not equal Database 950.00'})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Fewer'}));
  expect(screen.getByRole('img',{name:'API 450 equals Database 450.00'})).toBeVisible();
  expect(screen.getByRole('button',{name:'Fewer'})).toBeDisabled();
});
it('catches the shortcut and verifies the real fix',()=>{
  render(<Story/>);open('Test a fix before I use it');
  const panel=within(screen.getByRole('tabpanel'));
  expect(panel.getByText(/breaks 2 other orders/)).toBeVisible();
  fireEvent.click(panel.getByRole('button',{name:'Correct the formula'}));
  expect(panel.getByText(/5 of 5 pass/)).toBeVisible();
});
it('never changes the task by itself',()=>{
  vi.useFakeTimers();
  render(<Story/>);
  act(()=>{vi.advanceTimersByTime(60000)});
  expect(screen.getByRole('tab',{name:'Keep my project checked'})).toHaveAttribute('aria-selected','true');
});
