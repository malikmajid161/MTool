import { useState } from 'react';
import type { Examination } from '../../contracts/examination';
import { FileHelp, planFor } from './FileHelp';
import { request } from './api';
export function FolderFixes({
  data,
  pending,
  action,
  open,
  recheck,
}: {
  data: Examination;
  pending: boolean;
  action: (work: () => Promise<void>) => Promise<void>;
  open: (id: string) => void;
  recheck: () => Promise<void>;
}) {
  const [guide, showGuide] = useState(false);
  const [attempt, setAttempt] = useState('');
  const id = data.examination_id;
  const ready = data.status === 'finished' ? data.problems.filter(planFor) : [];
  const other = data.problems.filter((item) => !ready.includes(item));
  return (
    <div className="fix-guide">
      <button
        className="primary"
        aria-expanded={guide}
        aria-controls="fix-checklist"
        onClick={() => showGuide(!guide)}
      >
        Review fixes
      </button>
      <section id="fix-checklist" aria-label="Fix checklist" hidden={!guide}>
        <h2>Review fixes</h2>
        <code>{data.folder}</code>
        {ready.length > 0 && (
          <p>
            Approve one change. Mtool will apply it, run the listed checks and
            open a fresh report automatically.
          </p>
        )}
        <ol>
          {[...ready, ...other].map((item) => (
            <li key={id + item.id}>
              <strong>{item.title}</strong>
              {item.place && (
                <code>
                  {item.place.file}:{item.place.line} · {item.place.certainty}
                </code>
              )}
              <p>{item.why}</p>
              {(() => {
                const plan = planFor(item);
                if (!plan || data.status !== 'finished')
                  return (
                    <>
                      <b>No tested fix available</b>
                      <FileHelp project={data.project} item={item} />
                    </>
                  );
                return (
                  <>
                    <pre dir="ltr">{plan.diff}</pre>
                    <p>
                      After applying this change, Mtool will retest the project.{' '}
                      {plan.retest}
                    </p>
                    {!attempt && (
                      <button
                        className="primary"
                        disabled={pending}
                        onClick={() =>
                          action(async () => {
                            setAttempt(item.id);
                            const result = await request<{
                              examination_id: string;
                            }>(
                              '/api/examinations' +
                                '/' +
                                encodeURIComponent(id) +
                                '/problems/' +
                                item.id +
                                '/apply',
                              {
                                method: 'POST',
                                headers: {
                                  'Content-Type': 'application/json',
                                },
                                body: JSON.stringify({
                                  plan_id: plan.plan_id,
                                }),
                              },
                            );
                            if (
                              typeof result.examination_id !== 'string' ||
                              !/^[\w-]+$/.test(result.examination_id) ||
                              result.examination_id === id
                            )
                              throw Error(
                                'No new test report received. Check the project before retrying.',
                              );
                            open(result.examination_id);
                          })
                        }
                      >
                        Approve and fix
                      </button>
                    )}
                    {attempt === item.id && (
                      <p role="status">
                        {pending
                          ? 'Applying the approved change and requesting a fresh test report…'
                          : 'Recheck the folder for a new plan.'}
                      </p>
                    )}
                  </>
                );
              })()}
            </li>
          ))}
        </ol>
        <button disabled={pending} onClick={() => action(recheck)}>
          Recheck folder
        </button>
      </section>
    </div>
  );
}
