import { useState } from 'react';
import { RepositorySetup } from './RepositorySetup';
import type { Project } from '../../contracts/evidence';
import './trace-start.css';

type Folder = Map<string, Folder | null>;
function readPaths(files: FileList) {
  const tree: Folder = new Map();
  const root = files[0]?.webkitRelativePath.split('/')[0];
  for (const file of Array.from(files)) {
    const [folder, ...path] = file.webkitRelativePath.split('/');
    if (
      folder !== root ||
      !path.length ||
      path.some(
        (name) =>
          !name || name.startsWith('.') || ['node_modules', 'dist', 'build', 'coverage'].includes(name),
      )
    )
      continue;
    let branch = tree;
    for (const part of path.slice(0, -1)) {
      const child: Folder = branch.get(part) ?? new Map();
      branch.set(part, child);
      branch = child;
    }
    branch.set(path[path.length - 1], null);
  }
  return { root, tree };
}

function Branch({ tree }: { tree: Folder }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(60);
  return (
    <ul>
      {Array.from(tree)
        .slice(0, limit)
        .map(([name, children]) => (
          <li key={name}>
            {children ? (
              <details
                onToggle={(e) => {
                  const expanded = e.currentTarget.open;
                  setOpen((old) => {
                    const next = new Set(old);
                    if (expanded) next.add(name);
                    else next.delete(name);
                    return next;
                  });
                }}
              >
                <summary>{name}</summary>
                {open.has(name) && <Branch tree={children} />}
              </details>
            ) : (
              name
            )}
          </li>
        ))}
      {tree.size > limit && (
        <li>
          <button onClick={() => setLimit(limit + 60)}>Show more files</button>
        </li>
      )}
    </ul>
  );
}

export function TraceStart({
  project,
  onPreview,
}: {
  project: Project;
  onPreview: (active: boolean) => void;
}) {
  const [folder, setFolder] = useState<ReturnType<typeof readPaths>>();
  const [github, setGithub] = useState(false);
  return (
    <div className="trace-start">
      <section>
        <span className="eyebrow">Active project · {project.name}</span>
        <h1>Start a local trace</h1>
        <p>Choose a build and run the check. Mtool repeats the working case twice, then changes the input.</p>
        <div className="trace-path" aria-label="Trace stages" role="group">
          {['Browser', 'API', 'Database'].map((label, index) => (
            <div key={label}>
              <b>{label}</b>
              <span>{['What appeared', 'What the server returned', 'What was saved'][index]}</span>
            </div>
          ))}
        </div>
        <p className="rule">
          <span>Expected behavior</span>
          {project.rule.statement}
        </p>
        {project.cases.map((c) => (
          <p key={c.role}>
            <b>{c.role === 'working' ? 'Working case' : 'Changed input'}</b> · {c.label}
          </p>
        ))}
        <a href="#history">Open a previous trace ↓</a>
      </section>
      <section>
        <h2>Project files</h2>
        <div className="project-source" role="group" aria-label="Project source">
          <button
            aria-pressed={!github}
            onClick={() => {
              setGithub(false);
              onPreview(!!folder);
            }}
          >
            Local folder
          </button>
          <button
            aria-pressed={github}
            onClick={() => {
              setGithub(true);
              onPreview(true);
            }}
          >
            GitHub
          </button>
        </div>
        {github ? (
          <RepositorySetup />
        ) : (
          <>
            <p>
              Preview a folder on this device. Only file names are used. The server runs the project
              configured in its own <code>mtool.manifest.json</code>.
            </p>
            <input
              id="project-directory"
              className="sr-only"
              type="file"
              multiple
              {...{ webkitdirectory: '' }}
              onChange={(e) => {
                const files = e.currentTarget.files;
                if (files?.length) {
                  setFolder(readPaths(files));
                  onPreview(true);
                }
                e.currentTarget.value = '';
              }}
            />
            <label htmlFor="project-directory">Choose project folder</label>
            {folder && (
              <>
                <h3>{folder.root}</h3>
                <p role="status">
                  {folder.tree.has('mtool.manifest.json')
                    ? 'Manifest found.'
                    : 'No mtool.manifest.json at the folder root.'}{' '}
                  Preview only. Close to run {project.name}.
                </p>
                <div className="folder-tree">
                  {folder.tree.size ? <Branch tree={folder.tree} /> : <p>No visible files.</p>}
                </div>
                <small>Hidden files, dependencies and build output are excluded.</small>
                <p>
                  From Mtool, run <code>npm run init -- "&lt;folder&gt;"</code> if the folder needs a
                  manifest. Only initialize trusted projects. Restart with{' '}
                  <code>npm start -- --project "&lt;folder&gt;"</code>.
                </p>
                <button
                  onClick={() => {
                    setFolder(undefined);
                    onPreview(false);
                  }}
                >
                  Close preview
                </button>
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
