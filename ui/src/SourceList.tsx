import {useState} from 'react';
import type {SourceReceipt} from '../../contracts/health';
import {Location} from './ReportDetails';
import {DisclosureIcon} from './DisclosureIcon';

export function PathFilter({label,value,count,total,change}:{label:string;value:string;count:number;total:number;change:(q:string)=>void}) {
  return <div className="path-filter">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input type="search" placeholder="Search files" aria-label={label} value={value} onChange={e=>change(e.target.value)}/>
    <span aria-live="polite">{count} / {total}</span>
  </div>;
}

const explanations = {
  type: ['Unsupported file type', 'Use the tool for that language or format to check these files separately.'],
  size: ['File size limit', 'The source reader skips files of 500 KB or larger. Review the original source separately.'],
  policy: ['Excluded by name', 'Environment and dependency lock files follow separate review rules.'],
  resource: ['Supporting files', 'Documents and media can have separate checks outside the source reader.'],
};

function Omissions({receipt}:{receipt:SourceReceipt}) {
  return <>{receipt.omissions?.map(group=>{
    const info=explanations[group.reason];
    if(!info)return null;
    return <div className="omission" key={group.reason}>
      <strong>{info[0]}</strong> <span>{group.count} {group.count===1?'file':'files'}</span>
      <p>{info[1]}</p>
      {group.examples.length>0 && <ul aria-label={'Examples · '+info[0]}>
        {group.examples.map(path=><li key={path}><code>{path}</code></li>)}
      </ul>}
    </div>;
  })}</>;
}

export function SourceCoverage({receipt}:{receipt?:SourceReceipt}) {
  if(!receipt?.partial && !receipt?.limited)return null;
  return <details className="source-coverage">
    <summary><strong>Partial source coverage</strong>{' '}<span className="read-count">{receipt.read.length} of {receipt.seen} files read</span></summary>
    {receipt.limited && <p>Inventory stopped at 5,000 source files. Check each project folder separately.</p>}
    {!receipt.read.length && <p>No source files were read. Choose a folder containing supported source files.</p>}
    <Omissions receipt={receipt}/>
  </details>;
}

export function SourceList({receipt,folder,revision}:{revision?:string;receipt?:SourceReceipt;folder:string}) {
  const [q,search]=useState('');
  const [limit,more]=useState(40);
  if(!receipt || !Array.isArray(receipt.read))return null;
  const matches=receipt.read.filter(file=>file.toLowerCase().includes(q.toLowerCase()));
  return <details className="report-group source-list">
    <summary><DisclosureIcon name="folder"/>Files read · {receipt.read.length} of {receipt.seen} encountered</summary>
    <p>{receipt.excluded} {receipt.excluded===1?'entry':'entries'} excluded before traversal. {receipt.limited?'Partial inventory · 5,000 file limit reached. ':''}The source reader opens supported files under 500 KB. Reading a file does not mean its tests ran.</p>
    {!receipt.partial && !receipt.limited && <Omissions receipt={receipt}/>}
    <PathFilter label="Filter files read" value={q} count={matches.length} total={receipt.read.length} change={value=>{search(value);more(40)}}/>
    {!matches.length && <p>{q?'No matching files.':'No source files were read.'}</p>}
    {matches.slice(0,limit).map(file=><div key={file}><Location folder={folder} revision={revision} file={file} label={file} line={1}/></div>)}
    {matches.length>limit && <button onClick={()=>more(limit+40)}>Show more files</button>}
  </details>
}

export function StepInfo({step,at,next,project}:{step:string;at:string;next?:string;project?:string}){
  const delta=next ? Date.parse(next)-Date.parse(at) : undefined;
  const url=step.match(/https?:\/\/[^\s]+/)?.[0];
  return <details className="step-info">
    <summary><span className="stream-event"><DisclosureIcon name="terminal"/>{step}</span></summary>
    <small>{project} · {new Date(at).toLocaleString()}</small>
    {delta!==undefined && delta>=0 && <p>Next event after {(delta/1000).toFixed(1)}s</p>}
    {step.startsWith('Installing packages for ') && <p>Command <code>npm ci --no-audit --no-fund</code> uses package-lock.json. Check the next exit event for the result.</p>}
    {url && <p>Browser target <a href={url} target="_blank" rel="noreferrer">{url}</a>. Temporary servers can close after the check.</p>}
    {!next && <p>Latest recorded event. Completion requires a result from the server.</p>}
  </details>
}
