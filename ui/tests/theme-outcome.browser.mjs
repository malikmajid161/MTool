// Run with node ui/tests/theme-outcome.browser.mjs. Only this authored fixture runs.
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {openBrowser} from '../../src/capture.ts';
import {proveCodeFix} from '../../src/agent/repair.ts';

const source = [
  'document.querySelector("button").onclick = () => {',
  '  document.body.dataset.theme = "dark";',
  '  try { localStorage.setItem("theme", "dark"); } catch {}',
  '};'
].join('\n');
const root=await mkdtemp(join(tmpdir(),'theme-outcome-'));
let browser;
try {
  await writeFile(join(root,'app.js'),source);
  const result=await proveCodeFix(root,{title:'An error is caught and thrown away',place:{file:'app.js',line:3}});
  if ('reason' in result) throw Error(result.reason);
  browser=await openBrowser();
  async function trial(script,blocked) {
    const page=await browser.newPage();
    try {
      await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html',body:'<button>Dark theme</button><p role="alert"></p>'}));
      await page.goto('https://fixture.test/');
      if(blocked) await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('Storage blocked')}});
      await page.addScriptTag({content:script});
      await page.getByRole('button').click();
      return await page.evaluate(()=>({
        changed:document.body.dataset.theme==='dark',
        saved:localStorage.getItem('theme')==='dark',
        warned:document.querySelector('[role=alert]').checkVisibility() && /could not save|could not be saved/i.test(document.querySelector('[role=alert]').innerText)
      }));
    } finally {await page.close()}
  }
  const baseline=await trial(source,true);
  const control=await trial(result.changed,false);
  const proposed=await trial(result.changed,true);
  const reference=await trial(source.replace('catch {}','catch { document.querySelector("[role=alert]").textContent="We could not save your theme"; }'),true);
  console.table({baseline,control,proposed,reference});
  assert.deepEqual(baseline,{changed:true,saved:false,warned:false});
  assert.deepEqual(control,{changed:true,saved:true,warned:false});
  assert.deepEqual(reference,{changed:true,saved:false,warned:true});
  assert.deepEqual(proposed,reference,'The source check passed but the user did not receive the expected warning.');
} finally {await browser?.close();await rm(root,{recursive:true,force:true,maxRetries:3})}
