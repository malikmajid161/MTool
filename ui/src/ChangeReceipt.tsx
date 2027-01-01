import {Outcome} from './FixIt';
import {starterTask} from './repairPreview';
import type { Examination, RepairResult } from '../../contracts/examination';

export function ChangeReceipt({data, result}: {data: Examination; result: RepairResult}) {
  const task = starterTask(result.file);
  const before = result.source === data.examination_id;
  const copy = result.folder !== result.original;
  const matched = result.kind === 'matched';
  const link = before ? result.report : result.source;
  if (!/^[\w-]+$/.test(link) || !result.file || !result.folder) return null;
  if (result.undone) return <section className="change-receipt" aria-label="Change summary">
    <div className="change-meta"><strong>Undone</strong><time dateTime={result.undone}>{new Date(result.undone).toLocaleString()}</time></div>
    <h2>{result.file}</h2>
    <p>{copy ? 'The changed copy was removed.' : 'The original file is back.'} This report describes the project while the change was there.</p>
    <a href={'?examination='+encodeURIComponent(result.source)}>View current report</a>
  </section>;
  return <section className="change-receipt" aria-label="Change summary">
    <div className="change-meta">
      <strong>{matched ? 'File matches the plan' : copy ? 'Applied in a copy' : 'Applied to the original'}</strong>
      <time dateTime={result.at}>{new Date(result.at).toLocaleString()}</time>
    </div>
    <h2>{result.file}</h2>
    {result.file === 'CHANGELOG.md' ?
      <p>{copy ? 'The copy' : 'The folder'} contains a starter file for release notes. This change only adds documentation.</p> :
      <p>{result.title}</p>}
    {!matched && <><Outcome proof={result.behavior}/><p>{result.behavior?.message}</p></>}
    {task && <p>{task}</p>}
    <div className="change-path">
      <strong>{copy ? 'Changed copy' : 'Changed folder'}</strong>
      <code>{result.folder}</code>
    </div>
    {copy && <p>Original folder unchanged · <b>{result.original.split(/[\\/]/).pop()}</b></p>}
    {before ? <p>This is the earlier report. Its findings describe the project before the change.</p> :
      <p role="status">{data.status === 'running' ? 'Checking the changed folder…' :
        data.status === 'finished' ? 'Recheck complete · ' + data.problems.length + (data.problems.length === 1 ? ' finding' : ' findings') + ' in this folder' :
        'The recheck did not finish. Review the steps below.'}</p>}
    <a className={before ? 'download' : ''} href={'?examination='+encodeURIComponent(link)}>
      {before ? copy ? 'View checked copy' : 'View updated report' : 'View earlier report'}
    </a>
  </section>;
}
