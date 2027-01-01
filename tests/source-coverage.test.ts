import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWithReceipt } from '../src/health/source.ts';
import { newReview, runReview } from '../src/health/review.ts';
import { examine, newExamination } from '../src/agent/examine.ts';

async function project(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'source-scope-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 4 }));
  const output = join(root, 'mtool-output');
  const put = (file: string, text: string) => writeFile(join(root, file), text);
  const run = () => examine(newExamination(root, false), output, undefined, { memory: join(output, 'memory.json') });
  return { root, output, put, run };
}

test('receipt explains omissions without reading unknown files or publishing private filenames', async t => {
  const {root,put} = await project(t);
  await put('app.js','export const n = 1');
  await put('README.md','# Project');
  await put('.env.private-name','example');
  await mkdir(join(root,'node_modules'));
  const base = (await readWithReceipt(root)).receipt;
  assert.equal(base.partial,false);
  await put('large.ts',' '.repeat(500000));
  for (let i=0;i<9;i++) await put('code'+i+'.future','do not include contents');
  const {receipt} = await readWithReceipt(root);
  assert.equal(receipt.partial,true);
  assert.equal(receipt.seen,13);
  assert.equal(receipt.excluded,1);
  assert.deepEqual(receipt.read,['app.js']);
  assert.equal(receipt.omissions.reduce((n,g)=>n+g.count,0),12);
  const unknown = receipt.omissions.find(g=>g.reason==='type')!;
  assert.equal(unknown.count,9);
  assert.equal(unknown.examples.length,5);
  assert.deepEqual(receipt.omissions.find(g=>g.reason==='size')?.examples,['large.ts']);
  assert.doesNotMatch(JSON.stringify(receipt),/private-name|do not include contents/);
});

test('local history does not mark a previously reported issue fixed while its file is too large',async t=>{
  const {put,run} = await project(t);
  await put('other.js','const other=1');
  const code='try { save() } catch {}';
  await put('app.js',code);
  const first=await run();
  const issue=first.problems.find(p=>p.area==='reliability')!;
  assert.equal(issue.place?.file,'app.js');
  await put('app.js',code.padEnd(500000));
  const partial=await run();
  assert.equal(partial.status,'finished');
  assert.equal(partial.fixed.some(f=>f.file==='app.js'),false);
  assert.match(partial.summary,/Partial source coverage/);
  await put('app.js',code);
  assert.equal((await run()).problems.find(p=>p.title===issue.title)?.state,'known');
  await put('app.js','save()');
  assert.ok((await run()).fixed.some(f=>f.file==='app.js'));
});

test('saved mixed-language reviews disclose the gap without a healthy verdict',async t=>{
  const {root,put,output,run}=await project(t);
  await put('app.py','print(1)');
  await put('app.future','example');
  await put('README.md','# Example');
  await put('LICENSE','MIT');
  await put('CHANGELOG.md','# Changes');
  await mkdir(join(root,'.github','workflows'),{recursive:true});
  await put('.github/workflows/tests.yml','name: Tests\nsteps:\n  - run: pytest');
  const r=await runReview(newReview(root),root,output,undefined,{runs:false});
  const local=await run();
  for(const report of [r,local]){
    assert.equal(report.status,'finished',report.error ?? '');
    assert.notEqual(report.verdict,'healthy');
    assert.match(report.summary,/Partial source coverage/);
    assert.equal(report.sourceReceipt?.partial,true);
  }
  const saved=JSON.parse(await readFile(join(output,r.review_id,'health.json'),'utf8'));
  assert.deepEqual(saved.sourceReceipt,r.sourceReceipt);
  const markdown=await readFile(join(output,r.review_id,'health.md'),'utf8');
  assert.doesNotMatch(markdown,/undefined/);
  assert.match(markdown,/Partial source coverage/);
  assert.match(markdown,/2 of 6 files read/);
});
