// Opt-in smoke test. Start the built workbench with npm run serve, then run this file with Node.
import assert from 'node:assert/strict';
import {openBrowser} from '../../src/capture.ts';
const url='http://127.0.0.1:4317';
const repository='https://github.com/mrismail-m/hack_sphere';
const browser=await openBrowser();
const page=await browser.newPage({viewport:{width:1280,height:900}});
const errors=[],posts=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('request',r=>{if(r.method()==='POST')posts.push([new URL(r.url()).pathname,r.postDataJSON()])});
try {
  await page.goto(url+'/?projects');
  await page.getByRole('button',{name:'GitHub',exact:true}).click();
  await page.getByLabel('GitHub repository',{exact:true}).fill(repository);
  const start=Date.now();
  const reply=page.waitForResponse(r=>r.url().endsWith('/api/health-reviews')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Check repository',exact:true}).click();
  const {review_id}=await (await reply).json();
  console.log('Review',review_id);
  await page.locator('.review-stream[data-review="finished"],.review-stream[data-review="error"]').waitFor({timeout:195000});
  const report=await (await page.request.get(url+'/api/health-reviews/'+review_id)).json();
  assert.equal(report.status,'finished',report.error);
  console.log('Scan ms',Date.now()-start,report.revision,report.sourceReceipt.read.length,report.sourceReceipt.seen,report.verification);
  console.table(report.problems.map(x=>({id:x.id,title:x.title,verdict:x.verification?.verdict,preview:x.preview?.status,file:x.preview?.file})));
  await page.getByRole('link',{name:'Open repository report'}).click();
  await page.getByText('Source verification',{exact:true}).waitFor();
  console.log('Load ms',await page.evaluate(()=>performance.getEntriesByType('navigation')[0].loadEventEnd));
  assert.match(report.revision,/^[a-f0-9]{40}$/);
  assert.equal(report.verification.total,report.problems.length);
  assert.ok(report.problems.some(p=>p.preview?.status==='ready'));
  for(const width of [1280,360]) {
    await page.setViewportSize({width,height:840});
    for(const colorScheme of ['light','dark']) {
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      await page.reload();
      await page.getByText('Source verification',{exact:true}).waitFor();
      for(const p of report.problems) {
        const card=page.locator('#finding-'+p.id);
        const summary=card.locator(':scope > details:not([open]) > summary');
        if(await summary.count()) await summary.first().click();
        assert.equal(await card.locator('.source-check span').innerText(),p.verification.reason==='No verifier rule for this title.'?'Mtool cannot confirm this from source alone. Check the evidence below.':p.verification.reason);
        if(p.verification.verdict==='false-alarm')continue;
        if(p.title==='The project has no license'){assert.ok(await card.getByText('Add LICENSE with Mtool').isVisible());continue;}
        const button=card.getByRole('button',{name:p.preview.status==='ready'?'See the tested fix':'How to fix it'});
        await button.focus();
        await button.press('Enter');
        if(p.preview.status==='ready') {
          const diff=card.locator('pre[aria-label="Proposed change"]');
          const shown=await diff.textContent();
          if(p.preview.diff) {
            assert.equal(shown.trimEnd(),p.preview.diff.trimEnd());
            assert.ok(await card.getByText(p.preview.checked,{exact:true}).isVisible());
          } else assert.equal(shown,p.preview.content);
          assert.ok(await diff.isVisible());
          await diff.evaluate(el=>el.scrollIntoView({block:'center'}));
          if(process.env.MTOOL_SHOTS) await page.screenshot({path:process.env.MTOOL_SHOTS+'/preview-'+width+'-'+colorScheme+'.png'});
        } else if(await card.locator('.fix-panel .manual-advice').count()){
          await card.getByText('Show code example').click();
          assert.ok(await card.getByLabel('Example catch block').isVisible());
        } else assert.ok(await card.locator('.by-hand').getByText(p.preview.reason,{exact:true}).isVisible());
        assert.equal(await page.locator('#checkout-repair[open]').count(),0);
      }
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      console.log(width,colorScheme,'overflow',overflow);
      assert.ok(overflow<=0);
    }
  }
  assert.equal(await page.getByRole('button',{name:'Approve and fix'}).count(),0);
  assert.deepEqual(posts,[['/api/health-reviews',{repository,allow_runs:false}]]);
  assert.deepEqual(errors,[]);
  console.log('PASS',page.url());
} finally {await browser.close()}
