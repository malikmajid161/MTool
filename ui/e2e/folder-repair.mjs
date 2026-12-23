import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { startServer } from '../../src/server.ts';

// Only the provider is simulated. The local server, UI, project and test runner are real.
const root = await mkdtemp(join(tmpdir(), 'mtool-ui-repair-'));
const folder = join(root, 'calculator'),
  file = join(folder, 'src', 'sum.js');
const initial = 'export const sum = (a,b) => a - b;\n';
let calls = 0,
  app,
  browser;
const provider = http.createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  calls++;
  const change = body.includes('a - b')
    ? { file: 'src/sum.js', before: 'a - b', after: 'a + b' }
    : {};
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(change) } }],
      usage: { total_tokens: 10 },
    }),
  );
});
try {
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  Object.assign(process.env, {
    MTOOL_AI_URL: 'http://127.0.0.1:' + provider.address().port + '/v1',
    MTOOL_AI_MODEL: 'local-test',
    MTOOL_AI_KEY: 'local-test',
  });
  for (const dir of ['src', 'tests'])
    await mkdir(join(folder, dir), { recursive: true });
  await writeFile(
    join(folder, 'package.json'),
    JSON.stringify({
      name: 'calculator',
      type: 'module',
      scripts: { test: 'node --test --test-reporter=tap tests/*.test.js' },
    }),
  );
  await writeFile(
    join(folder, 'package-lock.json'),
    '{"lockfileVersion":3,"packages":{}}',
  );
  await writeFile(file, initial);
  await writeFile(
    join(folder, 'tests', 'sum.test.js'),
    'import assert from "node:assert/strict";\nimport {test} from "node:test";\nimport {sum} from "../src/sum.js";\ntest("adds",()=>assert.equal(sum(3,2),5));\n',
  );
  const run = () =>
    execFileSync(process.execPath, ['--test', 'tests/sum.test.js'], {
      cwd: folder,
      stdio: 'pipe',
    });
  assert.throws(run);
  app = await startServer(0, {
    output: join(root, 'reports'),
    memory: join(root, 'memory.json'),
  });
  const json = async (path, body) => {
    const r = await fetch(
      app.url + '/api/examinations' + path,
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {},
    );
    assert.equal(r.status < 300, true, 'HTTP ' + r.status);
    return r.json();
  };
  const finish = async (id) => {
    for (let i = 0; i < 240; i++) {
      const e = await json('/' + id);
      if (e.status !== 'running') {
        assert.equal(e.status, 'finished');
        return e;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw Error('scan timed out');
  };
  const source = await finish(
    (await json('', { folder, allow_runs: false, ai: true })).examination_id,
  );
  assert.equal(calls, 0);
  browser = await chromium.launch({
    channel: process.env.MTOOL_BROWSER || 'msedge',
  });
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });

  await page.goto(app.url + '/?examination=' + source.examination_id);
  await page.getByRole('button', { name: 'Review fixes' }).click();
  const requested = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' && r.url().endsWith('/api/examinations'),
  );
  await page
    .getByRole('button', { name: 'Run tests and find fixes with AI' })
    .click();
  const scan = await finish((await (await requested).json()).examination_id);
  assert.ok(
    scan.problems.find((p) => p.title === 'Test fails: adds')?.repair?.verified,
    'Expected a tested plan, provider calls ' + calls,
  );
  await page.waitForURL('**/?examination=' + scan.examination_id);
  await page.getByRole('button', { name: 'Review fixes' }).click();
  await page
    .getByText(/a \+ b/)
    .first()
    .waitFor();
  assert.equal(await readFile(file, 'utf8'), initial);
  console.log(
    'Real project failed. Preview verified. Original unchanged before approval.',
  );
  const applied = page.waitForResponse((r) => r.url().endsWith('/apply'), {
    timeout: 90000,
  });
  await page.getByRole('button', { name: 'Approve and fix' }).click();
  const result = await (await applied).json();
  assert.equal(result.applied?.status, 'applied', JSON.stringify(result));
  const next = await finish(result.examination_id);
  assert.ok(!next.problems.some((p) => p.title === 'Test fails: adds'));
  await page.waitForURL('**/?examination=' + next.examination_id);
  await page.getByText(result.applied.message, { exact: true }).waitFor();
  assert.equal(await readFile(file, 'utf8'), initial.replace('a - b', 'a + b'));
  run();
  console.log(
    'Approved through Edge. Automatic retest passed, fresh report opened, independent node --test passed.',
  );
} finally {
  await browser?.close();
  await app?.close();
  provider.closeAllConnections();
  provider.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
