// Build the UI first. Run from the repository root with node --test ui/tests/run-return.browser.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBrowser } from '../../src/capture.ts';
import { startServer } from '../../src/server.ts';
import { runSiteCheck } from '../../src/site/check.ts';

test('Back reopens the same running website check without repeating the submission', {timeout:120000}, async () => {
  const output = await mkdtemp(join(tmpdir(),'mtool-back-'));
  const target = createServer((_req, res) => {
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><html lang="en"><title>Test page</title><main><h1>Local page</h1></main></html>');
  });
  await new Promise(resolve => target.listen(0,'127.0.0.1',resolve));
  // Hold the job open until navigation is exercised, then run the actual browser check.
  const gate = Promise.withResolvers();
  const server = await startServer(0, { output, siteRunner: async (...args) => {
    await gate.promise;
    return runSiteCheck(...args);
  }});
  const browser = await openBrowser();
  const page = await browser.newPage({viewport:{width:360,height:780},colorScheme:'dark'});
  const errors = [];
  let submissions = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/api/site-checks')) submissions++;
  });
  try {
    await page.goto(server.url + '/?site');
    await page.getByPlaceholder('https://example.com').fill('http://127.0.0.1:' + target.address().port);
    await page.getByLabel(/I own this site/).check();
    await page.getByRole('button',{name:'Start check'}).click();
    await page.waitForURL(/\?site=[\w-]+$/);
    const url = page.url();
    await page.getByText(/Website check running/).waitFor();
    const then = performance.now();
    await page.goBack();
    const region = page.getByRole('region',{name:'Recent run'});
    const link = region.getByRole('link',{name:'View progress'});
    await link.waitFor();
    console.info('Back to progress link (ms)',Math.round(performance.now()-then));
    assert.equal(new URL(await link.getAttribute('href'), page.url()).href, url);
    assert.ok(await link.evaluate(el => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight));
    for (const [width,colorScheme] of [[360,'dark'],[1280,'light']]) {
      await page.setViewportSize({width,height:780});
      await page.emulateMedia({colorScheme});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await link.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(url);
    await page.getByText(/Website check running/).waitFor();
    await page.goBack();
    await link.waitFor();
    gate.resolve();
    const finished = region.getByRole('link',{name:'Open report'});
    await region.getByText('Finished').waitFor({timeout:60000});
    await finished.click();
    await page.waitForURL(url);
    await page.getByRole('region',{name:'Saved website check'}).waitFor();
    assert.equal(submissions,1);
    assert.deepEqual(errors,[]);
  } finally {
    gate.resolve();
    await browser.close();
    await server.close();
    target.close();
    await rm(output,{recursive:true,force:true,maxRetries:5});
  }
});
