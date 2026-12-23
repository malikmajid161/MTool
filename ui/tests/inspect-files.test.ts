import { it, expect, vi } from 'vitest';
import { inspectFiles } from '../src/inspectFiles';
function file(path: string, text = '') {
  return {
    webkitRelativePath: 'demo/' + path,
    slice: () => ({ text: async () => text }),
  } as File;
}
it('identifies Flask with MySQL without requirements and keeps source private', async () => {
  const result = await inspectFiles([
    file(
      'app.py',
      'from flask import Flask\nimport pymysql.cursors\npassword="private"',
    ),
    file('web/index.html'),
  ]);
  expect(Object.keys(result.stack)).toEqual(
    expect.arrayContaining(['Flask', 'Python', 'MySQL', 'HTML']),
  );
  expect(JSON.stringify(result)).not.toContain('private');
});
it('keeps nested suites distinct and never reads secrets or dependencies', async () => {
  const secret = vi.fn();
  const result = await inspectFiles([
    file(
      'apps/web/package.json',
      JSON.stringify({
        scripts: { test: 'secret command' },
        dependencies: { react: '1' },
      }),
    ),
    file('services/a/go.mod'),
    file('src/App.tsx'),
    file('tests/test_login.py'),
    ...['.env', 'node_modules/a/package.json'].map(
      (path) => ({ ...file(path), slice: secret }) as File,
    ),
  ]);
  expect(secret).not.toHaveBeenCalled();
  expect(Object.keys(result.stack)).toEqual(
    expect.arrayContaining(['React', 'TypeScript', 'Go']),
  );
  expect(result.suites).toContain('apps/web/package.json · test');
  expect(JSON.stringify(result)).not.toContain('secret command');
});
