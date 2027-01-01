import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkBehavior} from '../src/agent/behavior-proof.ts';

test('requires a reproduced failure and passing outcome on the actual changed file',async t=>{
 const root=await mkdtemp(join(tmpdir(),'proof-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const put=(file:string,s:string)=>writeFile(join(root,file),s);
 const run=(allowed=true)=>checkBehavior(root,'value.js','module.exports=1','module.exports=2',allowed);
 await put('value.js','module.exports=2');
 assert.equal((await run()).status,'unverified');
 const config=(run:string)=>put('mtool.manifest.json',JSON.stringify({acceptance:{total:{file:'value.js',run,timeout_s:2}}}));
 await config('node check.cjs');
 await put('check.cjs',"console.log(require('./value.js')===2?'MTOOL_PASS':'MTOOL_FAIL')");
 assert.equal((await run(false)).status,'unverified');
 assert.equal((await run()).status,'verified');
 for(const output of ['MTOOL_PASS','MTOOL_FAIL','']){
   await put('check.cjs','console.log('+JSON.stringify(output)+')');
   assert.notEqual((await run()).status,'verified');
 }
 await put('check.cjs','process.exit(1)');
 assert.equal((await run()).status,'unverified');
 await config('node ../check.cjs');
 assert.equal((await run()).status,'unverified');
 assert.equal(await readFile(join(root,'value.js'),'utf8'),'module.exports=2');
});
