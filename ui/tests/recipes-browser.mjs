// Production UI check against saved contract examples; never executes project code.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';

const root=resolve(import.meta.dirname,'../..');
const fixture=async name=>JSON.parse(await readFile(resolve(root,'contracts/examples',name+'.json'),'utf8'));
const recipe=await fixture('recipe-verified');
const runs=[await fixture('recipe-run-failed'),await fixture('recipe-run-passed')];
let posts=0;
const server=http.createServer(async(req,res)=>{
  try {
    const path=new URL(req.url,'http://localhost').pathname;
    if(path.startsWith('/api/')) {
      res.setHeader('Content-Type','application/json');
      if(path==='/api/project')return res.end(JSON.stringify({name:'Contract example project',folder:'Test fixture only',builds:[{id:'buggy',label:'Buggy build'},{id:'fixed',label:'Fixed build'}]}));
      if(path==='/api/recipes')return res.end(JSON.stringify([recipe]));
      if(req.method==='POST'&&path===`/api/recipes/${recipe.recipe_id}/runs`){posts++;return res.end(JSON.stringify(runs[(posts-1)%2]));}
      res.writeHead(404);return res.end('{}');
    }
    const file=resolve(root,'ui/dist',path==='/'?'index.html':'.'+path);
    if(!file.startsWith(resolve(root,'ui/dist')+sep)) {res.writeHead(404);return res.end();}
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.png':'image/png'})[extname(file)]||'application/octet-stream');
    res.end(await readFile(file));
  }catch{res.writeHead(500);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  for(const theme of ['light','dark']) for(const width of [360,1280,1920]) {
    await page.setViewportSize({width,height:900});
    await page.goto(`http://127.0.0.1:${server.address().port}/?recipes`);
    await page.getByRole('heading',{name:recipe.name}).waitFor();
    await page.getByRole('combobox',{name:/Theme/}).selectOption(theme);
    assert.equal(await page.getByRole('button',{name:'Run recipe'}).isDisabled(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${theme} ${width} overflow`);
    const before=posts;
    await page.getByRole('combobox',{name:/Build/}).selectOption('buggy');
    assert.equal(posts,before,'selection must not run a recipe');
    await page.getByRole('button',{name:'Run recipe'}).click();
    await page.getByRole('heading',{name:'Run result · failed'}).waitFor();
    await page.getByRole('combobox',{name:/Build/}).selectOption('fixed');
    await page.getByRole('button',{name:'Run recipe'}).click();
    await page.getByRole('heading',{name:'Run result · passed'}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${theme} ${width} result overflow`);
    console.log(`${theme} ${width}: proof, explicit run, failed/passed results, no overflow`);
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();await new Promise(done=>server.close(done));}
