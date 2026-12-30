import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {exampleFix} from '../src/exampleFix';
import {SavedReview} from '../src/SavedReview';
import {RemoteCard} from '../src/RemoteCards';

const revision='a'.repeat(40);
const problem={id:'h1',title:'There is no list of changes',severity:'note',area:'delivery',
  why:'Missing history',fix:'Start a changelog',place:null,evidence:[],more_places:[],
  verification:{verdict:'needs-human',reason:'Read the release history.'},
  preview:{status:'ready',file:'CHANGELOG.md',content:'# Changelog\n\n## [Unreleased]'}};
function stub(item:object){
  return vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({
    review_id:'run1',project:'org/service',status:'finished',summary:'Done',areas:[{area:'delivery',status:'problems'}],limits:[],experts:[],
    revision,sourceReceipt:{read:['run.py'],seen:1,excluded:0,limited:false},problems:[item],
    verification:{total:1,confirmed:0,needs_human:1,suspect:0}
  }));
}
it('opens the reviewed change before asking for a folder and never applies a preview',async()=>{
  const api=stub(problem);
  render(<SavedReview id="run1"/>);
  fireEvent.click(await screen.findByRole('button',{name:'See the tested fix'}));
  expect(screen.getByText(/## \[Unreleased\]/)).toBeVisible();
  expect(screen.getByText('Read the release history.')).toBeVisible();
  expect(screen.getByText('1 needs review')).toBeVisible();
  expect(screen.getByText('run.py').closest('a')).toHaveAttribute('href','https://github.com/org/service/blob/'+revision+'/run.py#L1');
  expect(document.querySelector('#checkout-repair')).not.toHaveAttribute('open');
  expect(screen.queryByText(/Approve and fix/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Choose the folder on my computer'}));
  expect(screen.getByPlaceholderText('Paste a folder path')).toHaveFocus();
  expect(api.mock.calls.every(([,init])=>!init?.method || init.method==='GET')).toBe(true);
});
it('explains unavailable changes without opening a folder picker',async()=>{
  stub({...problem,preview:{status:'unavailable',reason:'Choose the right test command.'}});
  render(<SavedReview id="run1"/>);
  fireEvent.click(await screen.findByRole('button',{name:'How to fix it'}));
  expect(screen.getByText('Choose the right test command.')).toBeVisible();
  expect(document.querySelector('#checkout-repair')).not.toHaveAttribute('open');
});
it('does not offer a fix for a false alarm',async()=>{
  stub({...problem,verification:{verdict:'false-alarm',reason:'Already present.'}});
  render(<SavedReview id="run1"/>);
  expect(await screen.findByText('False alarm')).toBeVisible();
  expect(screen.getByText('Already present.')).toBeVisible();
  expect(screen.queryByRole('button',{name:/tested fix|How to fix/})).toBeNull();
});
it('shows the verification and tested preview in Projects',async()=>{
  stub(problem);
  render(<RemoteCard item={{kind:'github',id:'run1',target:'org/service',at:'2026-12-29'}} unfold again={vi.fn()}/>);
  expect(await screen.findByText('1 needs review')).toBeVisible();
  fireEvent.click(screen.getByText('Delivery'));
  expect(screen.getByText('Read the release history.')).toBeVisible();
  expect(screen.getByText('Tested preview ready')).toBeVisible();
});
it('tells how to fix an empty catch by hand, with an example marked as untested',async()=>{
  stub({...problem,title:'An error is caught and ignored',fix:'Handle the error, or say why it can be ignored.',
    place:{file:'public/app.js',line:23,first_line:22,certainty:'exact',lines:['applyTheme(next);','  try { localStorage.setItem("t", next); } catch {}']},
    preview:{status:'unavailable',reason:'No automatic change is available for this finding.'}});
  render(<SavedReview id="run1"/>);
  fireEvent.click(await screen.findByRole('button',{name:'How to fix it'}));
  expect(screen.getByText('Example · not tested')).toBeVisible();
  expect(screen.getByText('try { localStorage.setItem("t", next); } catch (error) { console.warn(error); }')).toBeVisible();
  expect(document.querySelector('.hand-fix')).toHaveTextContent('Handle the error, or say why it can be ignored.');
  fireEvent.click(screen.getByRole('button',{name:'Choose the folder on my computer'}));
  expect(screen.getByPlaceholderText('Paste a folder path')).toHaveFocus();
});
it('offers no example when the rewrite is not mechanical',()=>{
  const at=(file:string,line:string)=>exampleFix({file,line:1,first_line:1,certainty:'exact',lines:[line]});
  expect(at('a.py','except: pass')).toBeUndefined();
  expect(at('a.js','try{a()}catch{} try{b()}catch{}')).toBeUndefined();
  expect(at('a.ts','} catch (e) {}')?.then).toBe('} catch (e) { console.warn(e); }');
});
