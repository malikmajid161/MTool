import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newReview, runReview } from '../src/health/review.ts';
import { examine, newExamination } from '../src/agent/examine.ts';
import { verifyFindings } from '../src/agent/verify.ts';
import type { HealthProblem } from '../contracts/health.ts';

test('read-only GitHub reviews save a tested starter without an approval token or source edits', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mtool-repo-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const output = join(root, 'mtool-output');
  await writeFile(join(root, 'run.py'), 'try:\n    start()\nexcept Exception:\n    pass\n');
  await writeFile(join(root, 'README.md'), '# Service\n');
  const r = newReview(root);
  r.project = 'org/service';
  r.revision = 'a'.repeat(40);
  await runReview(r, root, output, undefined, { runs: false });
  assert.equal(r.status, 'finished', r.error ?? '');
  assert.equal(r.verification?.total, r.problems.length);
  assert.ok(r.problems.every(p => p.verification && p.preview));
  const caught = r.problems.find(p => p.area === 'reliability')!;
  assert.equal(caught.verification?.verdict, 'confirmed');
  assert.equal(caught.preview?.status, 'unavailable');
  const plan = r.problems.find(p => p.title === 'There is no list of changes')?.preview;
  assert.ok(plan?.status === 'ready');
  assert.equal(plan.file, 'CHANGELOG.md');
  assert.match(plan.content, /## \[Unreleased\]/);
  await assert.rejects(readFile(join(root, plan.file)), { code: 'ENOENT' });
  const saved = await readFile(join(output, r.review_id, 'health.json'), 'utf8');
  assert.doesNotMatch(saved, /"excerpt"|"plan_id"/);
  assert.equal(JSON.parse(saved).revision, r.revision);
  assert.deepEqual(JSON.parse(saved).problems, r.problems);
});

test('both fresh and cached checks verify the project and return the tested creation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mtool-local-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'app.js'), 'try { start() } catch (err) {}');
  const output = join(root, 'mtool-output');
  for (const fresh of [true, false]) {
    const run = await examine(newExamination(root, false), output, undefined, { memory: join(output, 'memory.json'), fresh });
    assert.equal(run.status, 'finished', run.error ?? '');
    if (!fresh) assert.ok(run.steps.some(s => s.status === 'reused'));
    assert.equal(run.problems.find(p => p.area === 'reliability')?.verification?.verdict, 'confirmed');
    assert.equal(run.verification?.total, run.problems.length);
    const item = run.problems.find(p => p.title === 'There is no list of changes')!;
    assert.ok(item.repair?.verified && item.preview?.status === 'ready');
    assert.ok(item.repair.diff.endsWith(item.preview.content));
  }
});

test('a file below the reported 500 line threshold is not confirmed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mtool-length-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'a.js'), 'x\n'.repeat(450));
  const r = await verifyFindings(root, [{ title: '2 files have more than 500 lines', area: 'structure', place: { file: 'a.js', line: 1 } } as HealthProblem]);
  assert.equal(r.confirmed, 0);
});
