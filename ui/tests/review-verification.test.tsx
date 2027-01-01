import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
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
  expect(screen.getByText(/Replace the sample entry/)).toBeVisible();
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
it('shows the tested change of existing code and what did not run',async()=>{
  stub({...problem,preview:{status:'ready',file:'public/app.js',content:'x',diff:'--- a/public/app.js\n+++ b/public/app.js\n@@ -1,1 +1,1 @@\n-try { a() } catch {}\n+try { a() } catch (error) { console.error(error); }',checked:"The finding is gone. Your project's tests did not run."}});
  render(<SavedReview id="run1"/>);
  fireEvent.click(await screen.findByRole('button',{name:'See the tested fix'}));
  const change=screen.getByLabelText('Proposed change');
  expect(change).toHaveTextContent('+try { a() } catch (error) { console.error(error); }');
  expect(screen.getByText(/tests did not run/)).toBeVisible();
  expect(screen.queryByText(/Approve and fix/)).toBeNull();
});
it('shows manual work and the observed lines on the finding card',async()=>{
  stub({...problem,title:'An error is caught and thrown away',
    place:{file:'public/app.js',line:23,first_line:23,lines:['try { save() } catch {}']},
    more_places:[{file:'public/app.js',line:434}],
    verification:{verdict:'confirmed',reason:'The catch block is still empty.'},
    preview:{status:'unavailable',reason:'No automatic change.'}});
  render(<RemoteCard item={{kind:'github',id:'run1',target:'org/service',at:'2026-12-29'}} unfold again={vi.fn()}/>);
  fireEvent.click(await screen.findByText('Delivery'));
  expect(screen.getByText('Manual change needed')).toBeVisible();
  fireEvent.click(screen.getByText('View source evidence'));
  expect(screen.getByText(/try \{ save/)).toBeVisible();
  expect(screen.getByText('public/app.js:434').closest('a')).toHaveAttribute('href','https://github.com/org/service/blob/'+revision+'/public/app.js#L434');
});
it('shows why an empty catch needs a decision before any automatic action',async()=>{
 stub({...problem,title:'An error is caught and thrown away',preview:{status:'unavailable',reason:'No automatic change.'}});
 render(<SavedReview id="run1"/>);
 fireEvent.click(await screen.findByRole('button',{name:'How to fix it'}));
 expect(screen.getByText(/An empty catch can be intentional/)).toBeVisible();
 expect(screen.queryByRole('button',{name:'See the tested fix'})).toBeNull();
});
it('shows only the tested lines and proof in a Projects code preview',async()=>{
  stub({...problem,preview:{status:'ready',file:'public/app.js',content:'unrelated whole file',diff:'-old line\n+new line',checked:'Source check passed. Tests did not run.'}});
  render(<RemoteCard item={{kind:'github',id:'run1',target:'org/service',at:'2026-12-29'}} unfold again={vi.fn()}/>);
  fireEvent.click(await screen.findByText('Delivery'));
  fireEvent.click(screen.getByText('Preview public/app.js'));
  expect(screen.queryByText('unrelated whole file')).toBeNull();
  expect(screen.getByLabelText('Proposed change')).toHaveTextContent('-old line +new line');
  expect(screen.getByText('Source check passed. Tests did not run.')).toBeVisible();
});

it('separates source proof from user feedback on a failed theme save',async()=>{
 stub({...problem,title:'An error is caught and thrown away',
  place:{file:'app.js',line:3,first_line:3,lines:['try { localStorage.setItem("theme", next) } catch {}']},
  preview:{status:'ready',file:'app.js',diff:'+console.error(error)',content:'example',checked:'Source checked.'}});
 render(<SavedReview id="run1"/>);
 fireEvent.click(await screen.findByRole('button',{name:'See the tested fix'}));
 expect(screen.getByText(/Block site storage and change the theme/)).toBeVisible();
});
