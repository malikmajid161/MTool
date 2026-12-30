import { RequestHelp, failedRequest, type StepInfo } from './RequestHelp';
import { SourceCheck, RepositoryPreview } from './Verification';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { ByHand } from './FixIt';
import { LastChange } from './GitHistory';
import type { Examination, ExaminedProblem } from '../../contracts/examination';
import type { HealthProblem } from '../../contracts/health';
import {planFor} from './FileHelp';
import {LicensePlan} from './LicensePlan';

function editorLink(folder:string|undefined,file:string,line:number,revision?:string){
  if(!folder || !Number.isSafeInteger(line) || line<1)return;
  const base=folder.replaceAll('\\','/').replace(/\/$/,'');
  const path=file.replaceAll('\\','/');
  if(!path || path.startsWith('/') ||
    path.includes(':') || /[\x00-\x1f]/.test(base+path) ||
    path.split('/').some(part=>!part || part==='.' || part==='..'))return;
  if (/^[\w-]+\/[\w.-]+$/.test(base) && !base.endsWith('/..') && !base.endsWith('/.'))
    return 'https://github.com/'+base+'/blob/'+(revision && /^[a-f0-9]{40}$/.test(revision) ? revision : 'HEAD')+'/'+path.split('/').map(encodeURIComponent).join('/')+'#L'+line;
  if(!/^(?:[A-Za-z]:\/|\/(?!\/))/.test(base)) return;
  const full=(base+'/'+path).split('/').map((part,i)=>i===0 ? part : encodeURIComponent(part)).join('/');
  return 'vscode://file/'+full.replace(/^\//,'')+':'+line;
}

export function Location({folder,file,line,label,revision}:{folder?:string;revision?:string;file:string;line:number;label?:string}){
  const href=editorLink(folder,file,line,revision);
  const text=<code>{label ?? file+':'+line}</code>;
  return href ? <a href={href} target={href.startsWith('https:')?'_blank':undefined} rel="noreferrer">{text}</a> : text;
}

type Actions={examination?:string;steps?:StepInfo[];folder?:string;revision?:string;review?:(id:string)=>void;fix?:{use:(item:ExaminedProblem)=>ReactNode;recheck:()=>void;disabled?:boolean}};
/** The suggestion of an examined folder, as something to use and not only to read. */
function UseSuggestion({item,location,fix,review}:{item:ExaminedProblem;location?:ReactNode;fix:NonNullable<Actions['fix']>;review?:(id:string)=>void}) {
  const [open,show]=useState(false),panel=useId(),ready=!!planFor(item);
  return <div className="fix-panel">
    <button type="button" className={(ready?'primary ':'')+'fix-open'} aria-expanded={open} aria-controls={panel} onClick={()=>show(!open)}>{open?'Close':ready?'Fix this':'How to fix it'}</button>
    <div id={panel} hidden={!open}>{open&&(ready?fix.use(item):<ByHand item={item} location={location}
      reason={item.preview?.status==='unavailable'&&item.preview.reason||'Mtool has no tested change for this finding. It needs a decision about how your project should work.'}
      again={<><button type="button" disabled={fix.disabled} onClick={fix.recheck}>Check again</button>{review&&<button type="button" onClick={()=>review(item.id)}>More help</button>}</>}/>)}</div>
  </div>;
}
function Finding({
  folder,review,revision,fix,steps,examination,
  item,
  first,
  all,
}: Actions & {
  item: HealthProblem;
  first: boolean;
  all: HealthProblem[];
}) {
  const p = item as Partial<ExaminedProblem>;
  const place = item.place;
  const requestHelp = failedRequest(item) && !planFor(item as ExaminedProblem) && item.verification?.verdict !== 'false-alarm';
  const large = item.area==='structure' && /more than .*lines/i.test(item.title);
  const audit = item.area==='packages' && /known weaknesses/i.test(item.title);
  const license = item.area==='documents' && /has no license/i.test(item.title);
  const link=place && editorLink(folder,place.file,place.line,revision);
  const content = (
    <>
      <div className="proof-strip">
        {p.state && (
          <b className={p.state}>
            {p.state === 'returned' ? 'Returned' : p.state}
          </b>
        )}
        {p.proof && (
          <b className={p.proof}>
            {p.proof === 'ran'
              ? 'Observed during execution'
              : 'Found in source'}
          </b>
        )}
        {p.first_seen && (
          <small>
            First seen {new Date(p.first_seen).toLocaleDateString()}
          </small>
        )}
      </div>
      <SourceCheck check={item.verification}/>
      {p.introduced && <LastChange change={p.introduced} />}
      {requestHelp ? <RequestHelp examination={examination} item={item} steps={steps}/> : <><div className="reason-pair">
        <div>
          <h4>Why it matters</h4>
          <p>{item.why}</p>
        </div>
        {item.verification?.verdict !== 'false-alarm' && <div>
          <h4>Suggested change</h4>
          <p>{item.fix}</p>
        </div>}
      </div>
      {audit && <p>Review the affected packages below. The highlighted declaration shows where a dependency enters the project. It does not prove that the affected feature runs in your app. Preview dependency updates and test the build before merging.</p>}
      {large && <p>Whole file · The line total triggered this warning. Line 1 opens the file. Start with one independent section, extract it into a component and compare its behavior before and after.</p>}
      {item.verification?.verdict === 'false-alarm' ? null : license ? <LicensePlan/> :
        fix && 'state' in item ? <UseSuggestion item={item as ExaminedProblem} fix={fix} review={review} location={place && <Location folder={folder} revision={revision} file={place.file} line={place.line}/>}/> :
        review && item.preview && !('state' in item) ? <RepositoryPreview item={item} location={place && <Location folder={folder} revision={revision} file={place.file} line={place.line}/>} checkout={()=>review(item.id)}/> :
        review && <button className="primary repair-jump" onClick={()=>review(item.id)}>
        {planFor(item as ExaminedProblem) ? 'Review tested fix' : p.state ? 'View manual fix' : 'Prepare fix'}
      </button>}
      {place ? (
        <div className="reference">
          <Location folder={folder} revision={revision} file={place.file} line={place.line}/>{' '}
          · {large ? 'File start' : audit ? 'Dependency declaration' : place.certainty === 'exact' ? 'Exact location' : 'Likely location'}
          {link && <a className="editor-jump" href={link}>{link.startsWith('https:')?'Open on GitHub ↗':'Open in VS Code ↗'}</a>}
          {!large && place.lines?.length>0 && <pre>{place.lines.map((line,i)=><span key={i} style={{display:'block',fontWeight:place.first_line+i===place.line?700:400}}>{place.first_line+i===place.line?'› ':'  '}{place.first_line+i}  {line}</span>)}</pre>}
        </div>
      ) : license ? null : <p className="no-location">No source file or line was recorded for this finding.</p>}
      </>}
      {item.evidence?.length > 0 && (
        <details open={audit || large}>
          <summary>Supporting evidence</summary>
          {item.evidence.map((line, i) => {
            const m=/^([^:\n]+\.[\w-]+):\s*(\d+)(\s+lines?\b)?/.exec(line);
            return <pre key={i}>{m ? <Location folder={folder} revision={revision} file={m[1]} line={m[3]?1:Number(m[2])} label={line}/> : line}</pre>
          })}
        </details>
      )}
      {item.more_places?.length > 0 && (
        <details>
          <summary>Other locations</summary>
          {item.more_places.map((loc, i) => (
            <p key={i}>
              <Location folder={folder} revision={revision} file={loc.file} line={loc.line}/>
            </p>
          ))}
        </details>
      )}
      {p.related?.map((id) => (
        <a key={id} href={'#finding-' + encodeURIComponent(id)}>
          {all.find((other) => other.id === id)?.title || id}
        </a>
      ))}
    </>
  );
  const title = (
    <>
      <span className={'severity ' + item.severity}>
        {item.severity} · {item.area}
      </span>
      <strong>{item.title}</strong>
    </>
  );
  return (
    <article
      id={'finding-' + item.id}
      className={first ? 'priority' : 'additional'}
    >
      {first ? (
        <>
          <h3>{title}</h3>
          {content}
        </>
      ) : (
        <details>
          <summary><h3 className="finding-title">{title}</h3></summary>
          {content}
        </details>
      )}
    </article>
  );
}
export function Findings({ problems,...actions }: Actions & { problems: HealthProblem[] }) {
  useEffect(()=>{
    if (!location.hash.startsWith('#finding-')) return;
    const item = problems.find(p=>'#finding-'+encodeURIComponent(p.id)===location.hash);
    if (!item) return;
    const target=document.getElementById('finding-'+item.id);
    const details=target?.querySelector(':scope > details');
    if (details instanceof HTMLDetailsElement) details.open=true;
    target?.scrollIntoView?.({block:'start'});
  },[problems]);
  return (
    <div className="findings">
      {problems.length > 0 && (
        <>
          <h2>Start here</h2>
          <Finding {...actions} item={problems[0]} first all={problems} />
        </>
      )}
      {problems.length > 1 && <h2>Other findings</h2>}
      {problems.slice(1).map((item) => (
        <Finding {...actions} key={item.id} item={item} first={false} all={problems} />
      ))}
    </div>
  );
}

export function ReportExport({ data }: { data: Examination }) {
  return (
    <>
      {' '}
      <button onClick={() => window.print()}>Print / Save PDF</button>
      <a
        download="project-report.json"
        href={
          'data:application/json;charset=utf-8,' +
          encodeURIComponent(
            JSON.stringify(
              data,
              (key, value) =>
                key === 'git' && value
                  ? {
                      ...value,
                      remote: null,
                      host: null,
                      last_commit:
                        value.last_commit?.match?.(/^[a-f\d]{7,40}\b/i)?.[0] ??
                        null,
                    }
                  : value,
              2,
            ),
          )
        }
      >
        Export JSON
      </a>
    </>
  );
}

export function CoverageNotes({ limits }: { limits: string[] }) {
  return (
    <>
      {limits.map((text, index) => {
        if (
          text ===
          'Nothing found means that these steps found nothing. It does not prove that the project has no mistakes'
        )
          return (
            <p key={index}>
              Results cover only the checks that ran. Skipped and blocked checks
              remain untested.
            </p>
          );
        const omitted =
          /^(.+): (\d+ failed requests?) not counted, because the pages were opened without their server$/.exec(
            text,
          );
        if (!omitted) return <p key={index}>{text}</p>;
        return (
          <div key={index} className="scope-warning">
            <strong>Browser check used a separate server</strong>
            <p>
              <code>{omitted[1]}</code> · {omitted[2]} excluded from this
              report.
            </p>
            <p>
              The browser opened static files separately from the application.
              This report cannot tell whether those requests also fail in the
              running app.
            </p>
            <a href="?site">Check the running website</a>
          </div>
        );
      })}
    </>
  );
}
