// Local command-line interface for the engine's read-only review mode.
import { realpath, stat } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { newReview, runReview } from '../src/health/review.ts';
import { OUTPUT } from '../src/project.ts';

import { createInterface } from 'node:readline/promises';
let input = process.argv[2];
if (!input) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try { input = (await terminal.question('Project folder: ')).trim().replace(/^"(.+)"$/, '$1'); }
  finally { terminal.close(); }
}
if (!input || !isAbsolute(input) || !(await stat(input)).isDirectory()) {
  throw Error('Pass the full path of a project folder.');
}
const folder = await realpath(input);
const review = newReview(folder);
review.project = folder;
process.env.npm_config_offline = 'true';
process.env.npm_config_ignore_scripts = 'true';
await runReview(review, folder, join(OUTPUT, 'health'), () => {}, {
  runs: false, install: false, ai: false,
});
console.log(review.review_id, review.status, review.problems.length);
if (review.status === 'error') process.exitCode = 1;
