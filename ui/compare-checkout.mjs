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
const saved=[];
for(const path of reports){
  const report=JSON.parse(await readFile(path,'utf8'));
  const id=report.review_id??report.examination_id;
  if(!/^\d{14}-[a-f0-9]{6}$/.test(id)||report.status!=='finished')throw Error('Expected a finished report.');
  if(report.review_id ? remote.toLowerCase()!==('https://github.com/'+report.project).toLowerCase()
    : resolve(report.folder)!==resolve(folder))throw Error('The project does not match this checkout.');
  saved.push(report);
}
const local=git('status','--porcelain').trim()?null:saved.filter(r=>r.examination_id&&!r.review_id)
  .sort((a,b)=>b.started_at.localeCompare(a.started_at))[0];
const paths=r=>JSON.stringify([...r.sourceReceipt.read].sort());
const sameIssue=(a,b)=>a.area===b.area && a.title===b.title && a.place?.file===b.place?.file && a.place?.line===b.place?.line;
for(const report of saved){
  const id=report.review_id??report.examination_id;
  const result=await auditFiles(report.sourceReceipt.read,report.problems,files);
  if(report.review_id && local && !result.missing.length && !report.sourceReceipt.limited && !local.sourceReceipt.limited && paths(report)===paths(local)){
    const matched=report.problems.filter(p=>local.problems.some(q=>sameIssue(p,q) && q.repair?.verified===true &&
      q.repair.plan_id && q.repair.diff?.trim() && !/^\+ create .* \(\d+ lines\)$/.test(q.repair.diff.trim()))).map(p=>p.id);
    if(matched.length) Object.assign(result,{local:local.examination_id,matched});
  }
  await writeFile(new URL(id+'.json',output),JSON.stringify({id,commit,...result}));
  ids.add(id);
  console.info(id, result.excluded.length,'outside source list,', result.missing.length,'missing in checkout');
}
await writeFile(index,JSON.stringify([...ids]));
