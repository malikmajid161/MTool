import { FileScope } from './FileScopePanel';
import { ReviewStream, useReview } from './ReviewStream';
import { post } from './api';
import { useState } from 'react';

export function repository(input: string) {
  const match =
    /^https:\/\/github\.com\/([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)\/([a-z0-9_.-]{1,104})\/?$/i.exec(
      input.trim().replace(/^github\.com\//i,'https://github.com/'),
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
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState('');
  const [failure, setFailure] = useState('');
  const stream = useReview(review, true);
  const path = '../mtool-' + repo.replace('/', '-');
  return (
    <>
      <p>
        Check a public repository without running its code.
      </p>
      <form
        className="repo-url"
        onSubmit={(event) => {
          event.preventDefault();
          event.currentTarget.querySelector<HTMLButtonElement>('.primary')?.click();
        }}
      >
        <label htmlFor="repository">GitHub repository</label>
        <input
          id="repository"
          name="repository"
          autoComplete="off"
          spellCheck={false}
          placeholder="github.com/owner/repo"
          required
          maxLength={200} disabled={busy || stream.active}
          onChange={() => {
            setError(false); setReview(''); setFailure('');
            setRepo('');
          }}
        />
        <button className="primary" type="button" disabled={busy || stream.active} onClick={async event => {
          const field = event.currentTarget.form?.elements.namedItem('repository') as HTMLInputElement;
          const value = repository(field.value);
          setError(!value); setReview(''); setFailure('');
          if (!value) return;
          setRepo('');
          setBusy(true);
          try {
            const result = await post<{review_id:string}>('/api/health-reviews', {
              repository: 'https://github.com/' + value, allow_runs: false,
            });
            if (typeof result.review_id !== 'string' || !/^[\w-]+$/.test(result.review_id)) throw Error('Invalid report identifier');
            setReview(result.review_id);
          } catch (error) { setFailure(error instanceof Error ? error.message : 'Could not check this repository.'); }
          finally { setBusy(false); }
        }}>{busy ? 'Checking repository…' : 'Check repository'}</button>
        <button type="button" onClick={event=>{
          const field = event.currentTarget.form!.elements.namedItem('repository') as HTMLInputElement;
          const value = repository(field.value);
          setRepo(repo ? '' : value ?? '');
          setError(!value);
          if (!value) field.value = '';
        }} disabled={busy || stream.active} aria-expanded={!!repo}>{repo ? 'Hide setup' : 'Show setup'}</button>
      </form>
      <FileScope remote/>
      {busy && <p role="status" className="processing-status">Requesting repository review…</p>}
      {review && <ReviewStream key={review} review={stream} id={review} inline />}
      {failure && <p role="alert">{failure}</p>}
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
          <h3>1. Clone locally</h3>
          <p>
            From the Mtool directory, clone into a new sibling folder. If cloning fails, stop and check the
            destination.
          </p>
          <Command text={'git clone -- "https://github.com/' + repo + '.git" "' + path + '"'} />
          <h3>2. Initialize the project</h3>
          <p>
            Review the code and its setup instructions first. Initializing runs project code and writes a
            manifest after you confirm the rules. Skip this step if already configured.
          </p>
          <Command text={'npm run init -- "' + path + '"'} />
          <h3>3. Start Mtool</h3>
          <p>Stop the current Mtool server, then start it with that checkout.</p>
          <Command text={'npm start -- --project "' + path + '"'} />
        </div>
      )}
    </>
  );
}


