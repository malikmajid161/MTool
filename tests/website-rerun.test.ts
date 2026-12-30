import {siteOwner} from '../src/agent/website-recheck.ts';
import {understand} from '../src/agent/understand.ts';
import {readSource} from '../src/health/source.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {startServer} from '../src/server.ts';
import {newExamination} from '../src/agent/examine.ts';

test('website recheck starts just the recorded site on a fresh port and records the browser response',async t=>{
  const root=await mkdtemp(join(tmpdir(),'website-rerun-')), folder=join(root,'project'), output=join(root,'output');
  const server=await startServer(0,{output});
  t.after(async()=>{await server.close();await rm(root,{recursive:true,force:true,maxRetries:5})});
  const exam=newExamination(folder,true), id=exam.examination_id;
  await mkdir(join(folder,'public'),{recursive:true});
  await writeFile(join(folder,'public','index.html'),'<link rel="stylesheet" href="/style.css"><p>Website recheck</p>');
  await writeFile(join(folder,'public','style.css'),'p{color:teal}');
  await mkdir(join(output,'examinations',id),{recursive:true});
  const problem={id:'p1',area:'interface',title:'A file or request on the page fails',step:'site:public',proof:'ran',evidence:['http://127.0.0.1:1/style.css: status 404']};
  const save=(runs:boolean)=>writeFile(join(output,'examinations',id,'examination.json'),JSON.stringify({...exam,status:'finished',runs,problems:[problem],steps:[{id:'site:public',status:'done'}]}));
  const post=(pid:string,allow=true)=>fetch(server.url+'/api/examinations/'+id+'/problems/'+pid+'/website',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({allow_runs:allow})});
  await save(false);
  assert.equal((await post('p1')).status,400);
  await save(true);
  assert.equal((await post('p1',false)).status,400);
  assert.equal((await post('unknown')).status,400);
  const r=await post('p1');
  assert.equal(r.status,202);
  const path=server.url+'/api/site-checks/'+(await r.json()).site_check_id;
  await (await fetch(path+'/events')).text();
  const result=await (await fetch(path)).json();
  assert.equal(result.status,'finished');
  assert.notEqual(new URL(result.url).port,'1');
  assert.equal(result.recheck.path,'/style.css');
  assert.equal(result.recheck.status,200);
  assert.equal(result.recheck.examination_id,id);
  assert.equal(result.recheck.server,'Static files');
  await assert.rejects(fetch(result.url,{signal:AbortSignal.timeout(2000)}));
});

test('a FastAPI mount belongs only to the directory served by the app',async t=>{
  const root=await mkdtemp(join(tmpdir(),'website-mount-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}));
  await mkdir(join(root,'app'));
  await writeFile(join(root,'requirements.txt'),'fastapi');
  await writeFile(join(root,'app','server.py'),[
    'app = FastAPI()',
    'assets = Path(__file__).resolve().parents[1] / "public"',
    'app.mount("/static", StaticFiles(directory=str(assets)), name="static")',
    '@app.get("/")',
    'def index(): return FileResponse(assets / "index.html")',
  ].join('\n'));
  for (const name of ['public','other']) {
    await mkdir(join(root,name));
    await writeFile(join(root,name,'index.html'),'<h1>Home</h1>');
  }
  const u=await understand(root), files=await readSource(root);
  assert.equal(siteOwner(root,join(root,'public'),u,files)?.kind,'FastAPI');
  assert.equal(siteOwner(root,join(root,'other'),u,files),undefined);
});
