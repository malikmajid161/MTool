// Local use only. Run after building, with a clean public Git checkout and saved report JSON paths.
// The comparison is served by this machine's local workbench until the next build.
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {auditFiles} from './src/evidence-review.ts';

const [folder,...reports]=process.argv.slice(2);
if(!folder || !reports.length) throw Error('Usage: node ui/compare-checkout.mjs <checkout> <report.json> ...');
const git=(...args)=>execFileSync('git',['-C',resolve(folder),...args],{encoding:'utf8',maxBuffer:8_000_000});
const commit=git('rev-parse','HEAD').trim();
const remote=git('remote','get-url','origin').trim().replace(/\.git$/,'');
const files=git('ls-tree','-rlz',commit).split('\0').filter(Boolean).map(row=>{
  const [mode,kind,hash,size]=row.slice(0,row.indexOf('\t')).split(/\s+/);
  const path=row.slice(row.indexOf('\t')+1);
  return {path,size:Number(size),text:kind==='blob'&&mode.startsWith('100')?async()=>git('cat-file','blob',hash):undefined};
});
const output=new URL('./dist/comparisons/', import.meta.url);
await mkdir(output,{recursive:true});
const index=new URL('index.json',output);
const ids=new Set(JSON.parse(await readFile(index,'utf8').catch(()=>'[]')));
for(const path of reports){
  const report=JSON.parse(await readFile(path,'utf8'));
  const id=report.review_id??report.examination_id;
  if(!/^\d{14}-[a-f0-9]{6}$/.test(id)||report.status!=='finished')throw Error('Expected a finished report.');
  if(report.review_id ? remote.toLowerCase()!==('https://github.com/'+report.project).toLowerCase()
    : resolve(report.folder)!==resolve(folder))throw Error('The project does not match this checkout.');
  const result=await auditFiles(report.sourceReceipt.read,report.problems,files);
  await writeFile(new URL(id+'.json',output),JSON.stringify({id,commit,...result}));
  ids.add(id);
  console.info(id, result.excluded.length,'outside source list,', result.missing.length,'missing in checkout');
}
await writeFile(index,JSON.stringify([...ids]));
