// Independent outcome gate for the authored theme fixture. No real project is loaded.
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {checkBehavior} from '../../src/agent/behavior-proof.ts';
import {proveCodeFix} from '../../src/agent/repair.ts';
const root=await mkdtemp(join(tmpdir(),'theme-gate-'));
const put=(name,text)=>writeFile(join(root,name),text);
const source='document.querySelector("button").onclick=()=>{ document.body.dataset.theme="dark"; try { localStorage.setItem("theme","dark"); } catch {} };';
try{
  await put('app.js',source);
  const plan=await proveCodeFix(root,{title:'An error is caught and thrown away',place:{file:'app.js',line:1}});
  if('reason' in plan)throw Error(plan.reason);
  await put('mtool.manifest.json',JSON.stringify({acceptance:{theme_warning:{file:'app.js',run:'node warning.mjs'}}}));
  const capture=new URL('../../src/capture.ts',import.meta.url).href;
  await put('warning.mjs',`
    import {openBrowser} from '${capture}';
    const browser=await openBrowser();
    try {
      const page=await browser.newPage();
      await page.setContent('<button>Dark theme</button><p role="alert"></p>');
      await page.evaluate(()=>Object.defineProperty(window,'localStorage',{value:{setItem(){throw Error('blocked')}}}));
      await page.addScriptTag({path:'app.js'});
      await page.getByRole('button').click();
      const ok=await page.evaluate(()=>document.body.dataset.theme==='dark' && /could not save/i.test(document.querySelector('[role=alert]').innerText));
      console.log(ok?'MTOOL_PASS':'MTOOL_FAIL');
    } finally {await browser.close()}
  `);
  for(const [expected,code] of [
    ['failed',source.replace('catch {}','catch (error) { console.error(error); }')],
    ['verified',plan.changed],
    ['verified',source.replace('catch {}','catch { document.querySelector("[role=alert]").textContent="We could not save your theme"; }')]
  ]){
    await put('app.js',code);
    const proof=await checkBehavior(root,'app.js',source,code,true);
    console.log(proof);
    assert.equal(proof.status,expected);
  }
}finally{await rm(root,{recursive:true,force:true,maxRetries:3})}
