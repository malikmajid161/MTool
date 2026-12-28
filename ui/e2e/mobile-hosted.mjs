import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const base='https://mtool-majid161.vercel.app/';
const b=await chromium.launch({channel:'msedge'});
try{
await Promise.all([320,390,1440].map(async width=>{
 const p=await b.newPage({viewport:{width,height:800},isMobile:width<600,hasTouch:true,colorScheme:width===390?'dark':'light'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(r.url().includes('127.0.0.1')||r.url().includes('/api/'))errors.push(r.url())});
 p.setDefaultTimeout(8000);
 if(width===320)await p.emulateMedia({reducedMotion:'reduce'});
 if(width<600)await p.addInitScript({path:require.resolve('axe-core/axe.min.js')});
 assert.equal((await p.goto(base)).status(),200);
 for(const [i,route] of ['projects','site','trace','tools','activity','investigation','recipes',''].entries()){
   const menu=p.getByRole('button',{name:'Navigation',exact:true});
   await p.locator('h1').first().waitFor();
   if(await menu.isVisible())await menu.tap();
   const link=p.locator('#destinations a[href="'+(route?'?'+route:'/')+'"]');
   await link.tap();
   await p.waitForURL(base+(route?'?'+route:''));
   await p.locator(route?'.browser-desk h1':'.welcome h1').waitFor();
   const submit=p.locator('main button.primary');
   const field=p.locator('main textarea');
   if(i<4)assert(await submit.isDisabled());
   if(i===0){
     const pick=async(name,body)=>{await p.locator('input[type=file]').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(body)});await submit.tap()};
     for(const [name,body] of [['bad.exe','x'],['large.json','x'.repeat(500001)]]){
       await pick(name,body);await p.getByRole('alert').waitFor();
     }
     await pick('test.json','{');await p.getByRole('status').getByText(/Invalid JSON syntax/).waitFor();
   }
   if(i===1){
     await p.getByRole('button',{name:'Paste HTML'}).tap();
     await field.fill('bad input');await submit.tap();await p.getByRole('alert').waitFor();
     await field.fill('<h1>Test</h1><img><script>throw Error()</script>');await submit.tap();await p.getByText(/lack an alt/).waitFor();
   }
   if(i===2){
     await field.first().fill('a\nb');await field.last().fill('a\nc');await submit.tap();await p.locator('main h2').getByText('First difference on line 2').waitFor();
   }
   if(i===3){
     await field.fill('{');await submit.tap();await p.getByRole('alert').waitFor();
     await field.fill('{"x":1}');await submit.tap();await p.getByText('Valid JSON').waitFor();
   }
   if(i===4)assert.equal(await p.locator('main section').count(),4);
   if(i===5)assert.equal(await p.locator('main section').count(),3);
   if(i===6)assert.equal(await p.locator('main nav a').count(),4);
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   console.log(width,route||'home','ok');
   if(width<600){
     await p.waitForTimeout(900);
     const violations=await p.evaluate(async()=>(await window.axe.run()).violations.map(v=>v.id));
     if(violations.length)errors.push([route,violations]);
   }
 }
 assert.deepEqual(errors,[]);
}));
}finally{await b.close()}
