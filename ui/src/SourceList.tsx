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

export function SourceList({receipt,folder,revision}:{revision?:string;receipt?:SourceReceipt;folder:string}) {
  const [q,search]=useState('');
  const [limit,more]=useState(40);
  if(!receipt || !Array.isArray(receipt.read))return null;
  const matches=receipt.read.filter(file=>file.toLowerCase().includes(q.toLowerCase()));
  return <details className="report-group source-list">
    <summary><DisclosureIcon name="folder"/>Files read · {receipt.read.length} of {receipt.seen} encountered</summary>
    <p>{receipt.excluded} {receipt.excluded===1?'entry':'entries'} excluded before traversal. {receipt.limited?'Partial inventory · 5,000 file limit reached. ':''}The source reader opens supported files under 500 KB. Reading a file does not mean its tests ran.</p>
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
