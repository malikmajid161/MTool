import { useState } from 'react';
import type { ExaminedProblem } from '../../contracts/examination';

export function planFor(item: ExaminedProblem) {
  const plan = (
    item as ExaminedProblem & {
      repair?: {
        verified: boolean;
        plan_id: string;
        diff: string;
        retest: string;
      };
    }
  ).repair;
  return plan?.verified === true &&
    typeof plan.plan_id === 'string' &&
    /^[\w-]+$/.test(plan.plan_id) &&
    /^[\w-]+$/.test(item.id) &&
    typeof plan.diff === 'string' &&
    plan.diff.trim() &&
    typeof plan.retest === 'string' &&
    plan.retest.trim()
    ? plan
    : null;
}

function Draft({ file, initial }: { file: string; initial: string }) {
  const [value, set] = useState(initial);
  return (
    <>
      <label>
        {file}
        <textarea
          rows={8}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <a
        download={file}
        href={'data:text/plain;charset=utf-8,' + encodeURIComponent(value)}
      >
        Download {file}
      </a>
    </>
  );
}

export function FileHelp({
  item,
  project,
}: {
  item: ExaminedProblem;
  project: string;
}) {
  switch (item.title) {
    case 'The project has no README':
      return (
        <>
          <p>
            This is the first page people see on GitHub. Replace the bracketed
            text, then save the file at the top of your project. Try the start
            command in a fresh checkout.
          </p>
          <Draft
            file="README.md"
            initial={
              '# ' +
              project +
              '\n\n[Who uses this project and what can they do?]\n\n## Getting started\n\n1. Install [required software and version].\n2. Run [setup command].\n3. Run [start command].\n4. Open [local address or output file].\n\n## Limitations\n\n[What is currently unsupported?]\n'
            }
          />
        </>
      );
    case 'There is no list of changes':
      return (
        <>
          <p>
            Keep a short history for users. Add one bullet per change under
            Unreleased. For example, describe which error a fix prevents. Add a
            version and date when you release.
          </p>
          <Draft
            file="CHANGELOG.md"
            initial={'# Changelog\n\n## Unreleased\n'}
          />
        </>
      );
    case 'No tests run when code is pushed':
      return (
        <>
          <p>
            GitHub can run your tests on each push. First check for
            package-lock.json and both test and build scripts in package.json.
            Only use this example for an npm project that supports Node 22. For
            other projects use the commands your team runs locally.
          </p>
          <p>
            Save as <code>.github/workflows/checks.yml</code>Push to a test
            branch and open GitHub → Actions → Checks. Check that the test step
            actually ran.
          </p>
          <Draft
            file="checks.yml"
            initial={`name: Checks
on: [push]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npm test
      - run: npm run build
`}
          />
        </>
      );
    default:
      return <p>{item.fix}</p>;
  }
}
