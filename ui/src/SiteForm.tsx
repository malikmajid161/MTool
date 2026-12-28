import { FileScope } from './FileScopePanel';
import { rememberRun } from './RunReturn';
import { DisclosureIcon } from './DisclosureIcon';
import { repository } from './RepositorySetup';
import { post } from './api';
import { validateRequest } from './siteValidation';
import { useState, useLayoutEffect, useRef } from 'react';
import type { NewSiteCheck, SiteStep } from '../../contracts/site';

const actions = {
  goto: ['Go to', 'Path or address'],
  fill: ['Fill', 'Field label'],
  click: ['Click', 'Button or link name'],
  expect_text: ['Expect text', 'Expected text'],
};
const step = () => ({ id: crypto.randomUUID(), action: 'goto', target: '' }) as SiteStep & { id: string };
type Flow = { id: string; name: string; steps: ReturnType<typeof step>[] };

export function SiteForm({ start, busy, initialUrl }: { start: (request: NewSiteCheck) => void; busy: boolean; initialUrl?:string }) {
  const [pages,setPages] = useState('10');
  const [address, setAddress] = useState(initialUrl ?? '');
  const [reviewing, setReviewing] = useState(false);
  const repo = repository(address);
  const [issue, setIssue] = useState('');
  const [flows, setFlows] = useState<Flow[]>([]);
  const focus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focus.current) document.getElementById(focus.current)?.focus();
    focus.current = null;
  }, [flows]);
  function edit(flow: Flow, patch: Partial<Flow>) {
    setFlows(flows.map((f) => (f === flow ? { ...f, ...patch } : f)));
  }
  return (
    <form
      autoComplete="off"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || reviewing) return;
        if (repo) {
          setIssue('');
          setReviewing(true);
          try {
            const result = await post<{review_id:string}>('/api/health-reviews', {
              repository: 'https://github.com/' + repo, allow_runs:false, ai:false,
            });
            if (typeof result.review_id !== 'string' || !/^[\w-]+$/.test(result.review_id)) throw Error();
            rememberRun('review', result.review_id);
            location.assign('?review=' + encodeURIComponent(result.review_id));
          } catch {
            setIssue('Could not start source review. Check repository access and wait for any running scan to finish.');
          } finally { setReviewing(false); }
          return;
        }
        const data = new FormData(e.currentTarget);
        const request = {
          url: String(data.get('url')),
          max_pages: Number(data.get('pages')),
          allowed: data.has('allowed'),
          flows: flows.map(({ name, steps }) => ({ name, steps: steps.map(({ id, ...s }) => s) })),
        };
        const message = validateRequest(request);
        setIssue(message);
        if (message) return;
        start(request);
        setFlows(
          flows.map((f) => ({ ...f, steps: f.steps.map((s) => (s.secret ? { ...s, value: '' } : s)) })),
        );
      }}
    >
      <div className="address-entry">
        <label>
          <span className="field-title">Website address</span>
          <input
            required
            maxLength={2000}
            name="url"
            value={address}
            disabled={reviewing}
            onChange={e=>{setAddress(e.target.value);setIssue('')}}
            type="text"
            inputMode="url"
            placeholder="https://example.com"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
      </div>
      {repo ? <section className="review-scope" aria-label="GitHub source review">
        <FileScope remote/>
        <strong>GitHub · {repo}</strong>
        <p>Review source files in a temporary copy. Project scripts will not run. No changes will be pushed.</p>
        <button className="primary" disabled={busy || reviewing}>{reviewing ? 'Starting review…' : 'Check repository'}</button>
        {issue && <p role="alert">{issue}</p>}
      </section> : <>
      <div className="consent">
        {' '}
        <label>
          <input required name="allowed" type="checkbox" />I own this site or have permission to test it
        </label>
        {issue && <p role="alert">{issue}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Starting…' : 'Start check'}
        </button>
      </div>
      <div className="scope">
        <div className="limit-row">
        <label>
          Pages to check
          <input required name="pages" type="number" min="1" max="50" value={pages} onChange={e=>setPages(e.target.value)} />
        </label>
        <div role="group" aria-label="Page limit shortcuts">
          {[1,10,25,50].map(n=><button key={n} type="button" aria-pressed={Number(pages)===n}
            onClick={()=>setPages(String(n))}>{n} {n===1?'page':'pages'}</button>)}
        </div>
        </div>
        <p className="limit-help">This is a maximum. The check may finish earlier if there are fewer linked pages.</p>
        <details>
          <summary><DisclosureIcon name="branch"/>Optional flows ({flows.length})</summary>
          <p>
            Use steps to test actions such as signing in or adding an item to a cart. Flows can submit forms
            and change data. Mark sensitive values as secret before typing.
          </p>
          {flows.map((flow) => (
            <fieldset key={flow.id}>
              <legend>Flow {flows.indexOf(flow) + 1}</legend>
              <label>
                Flow name
                <input
                  id={flow.id}
                  maxLength={100}
                  required
                  value={flow.name}
                  onChange={(e) => edit(flow, { name: e.target.value })}
                />
              </label>
              {flow.steps.map((s, i) => {
                const update = (patch: Partial<SiteStep>) =>
                  edit(flow, {
                    steps: flow.steps.map((item) => (item === s ? { ...item, ...patch } : item)),
                  });
                function move(to: number) {
                  const steps = flow.steps.slice();
                  steps.splice(i, 1);
                  steps.splice(to, 0, s);
                  focus.current = s.id;
                  edit(flow, { steps });
                }
                return (
                  <fieldset key={s.id}>
                    <legend>Step {i + 1}</legend>
                    <div className="inputs">
                      <label>
                        Action
                        <select
                          id={s.id}
                          value={s.action}
                          onChange={(e) =>
                            update({
                              action: e.target.value as SiteStep['action'],
                              target: '',
                              value: e.target.value === 'fill' ? '' : undefined,
                              secret: undefined,
                            })
                          }
                        >
                          {Object.entries(actions).map(([k, [name]]) => (
                            <option key={k} value={k}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {actions[s.action][1]}
                        <input
                          required
                          maxLength={2000}
                          value={s.target}
                          onChange={(e) => update({ target: e.target.value })}
                        />
                      </label>
                      {s.action === 'fill' && (
                        <>
                          <label>
                            <input
                              type="checkbox"
                              checked={!!s.secret}
                              onChange={(e) => update({ secret: e.target.checked, value: '' })}
                            />
                            Secret
                          </label>
                          <label>
                            Value
                            <input
                              autoComplete="off"
                              type={s.secret ? 'password' : 'text'}
                              value={s.value ?? ''}
                              onChange={(e) => update({ value: e.target.value })}
                            />
                          </label>
                        </>
                      )}
                    </div>
                    <div className="inputs">
                      <button type="button" disabled={!i} onClick={() => move(i - 1)}>
                        Move up
                      </button>
                      <button
                        type="button"
                        disabled={i === flow.steps.length - 1}
                        onClick={() => move(i + 1)}
                      >
                        Move down
                      </button>
                      <button
                        type="button"
                        disabled={flow.steps.length === 1}
                        onClick={() => {
                          focus.current = (flow.steps[i + 1] ?? flow.steps[i - 1]).id;
                          edit(flow, { steps: flow.steps.filter((item) => item !== s) });
                        }}
                      >
                        Remove step
                      </button>
                    </div>
                  </fieldset>
                );
              })}
              <div className="inputs">
                <button
                  type="button"
                  disabled={flow.steps.length >= 50}
                  onClick={() => {
                    const next = step();
                    focus.current = next.id;
                    edit(flow, { steps: [...flow.steps, next] });
                  }}
                >
                  Add step
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const index = flows.indexOf(flow);
                    focus.current = (flows[index + 1] ?? flows[index - 1])?.id ?? 'add-flow';
                    setFlows(flows.filter((f) => f !== flow));
                  }}
                >
                  Remove flow
                </button>
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            id="add-flow"
            disabled={flows.length >= 10}
            onClick={() => {
              const id = crypto.randomUUID();
              focus.current = id;
              setFlows([...flows, { id, name: '', steps: [step()] }]);
            }}
          >
            Add flow
          </button>
        </details>
      </div>{' '}
      </>}
    </form>
  );
}
