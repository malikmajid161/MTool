import { useState } from 'react';

function repository(input: string) {
  const match =
    /^https:\/\/github\.com\/([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)\/([a-z0-9_.-]{1,104})\/?$/i.exec(
      input.trim(),
    );
  if (!match) return;
  const name = match[2].replace(/\.git$/i, '');
  if (!name || name.length > 100 || name.endsWith('.')) return;
  return match[1] + '/' + name;
}

function Command({ text }: { text: string }) {
  const [status, setStatus] = useState('Copy');
  return (
    <div className="setup-command">
      <code>{text}</code>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setStatus('Copied');
          } catch {
            setStatus('Select the text to copy');
          }
        }}
      >
        {status}
      </button>
    </div>
  );
}

export function RepositorySetup() {
  const [repo, setRepo] = useState('');
  const [error, setError] = useState(false);
  const path = '../mtool-' + repo.replace('/', '-');
  return (
    <>
      <p>
        Prepare a local checkout for a Node.js and PostgreSQL project. Pasting a link does not download or run
        code.
      </p>
      <form
        className="repo-url"
        onSubmit={(event) => {
          event.preventDefault();
          const field = event.currentTarget.elements.namedItem('repository') as HTMLInputElement;
          const value = repository(field.value);
          setRepo(value ?? '');
          setError(!value);
          if (!value) field.value = '';
        }}
      >
        <label htmlFor="repository">GitHub repository</label>
        <input
          id="repository"
          name="repository"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://github.com/owner/repo"
          required
          maxLength={200}
          onChange={() => {
            setError(false);
            setRepo('');
          }}
        />
        <button type="submit">Show setup</button>
      </form>
      {error && (
        <p role="alert">
          Use https://github.com/owner/repo without credentials, extra paths or query parameters.
        </p>
      )}
      {repo && (
        <div key={repo} className="setup-steps">
          <a target="_blank" rel="noopener noreferrer" href={'https://github.com/' + repo}>
            {repo}
          </a>
          <p>
            From the Mtool directory, clone into a new sibling folder. If cloning fails, stop and check the
            destination.
          </p>
          <Command text={'git clone -- "https://github.com/' + repo + '.git" "' + path + '"'} />
          <p>
            Review the code and its setup instructions first. Initializing runs project code and writes a
            manifest after you confirm the rules. Skip this step if already configured.
          </p>
          <Command text={'npm run init -- "' + path + '"'} />
          <p>Stop the current Mtool server, then start it with that checkout.</p>
          <Command text={'npm start -- --project "' + path + '"'} />
        </div>
      )}
    </>
  );
}
