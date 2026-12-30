import {RecheckButton} from './RequestHelp';
import { Welcome } from './Welcome';
import { rememberRun } from './RunReturn';
import { LiveWatch } from './LocalTools';
import {lazy,Suspense} from 'react';
const Recipes = lazy(()=>import('./Recipes').then(m=>({default:m.Recipes})));
const Toolbox = lazy(()=>import('./Toolbox').then(m=>({default:m.Toolbox})));
import {ChooseProject} from './ChooseProject';
import {hasBundledShop} from './bundled';
import {InvestigationView, InvestigationList} from './InvestigationView';
import { Globe } from './Globe';
const Landing = lazy(()=>import('./Landing').then(m=>({default:m.Landing})));
import { validReport } from './siteValidation';
import { useEffect, useState } from 'react';
import type { NewSiteCheck, SiteCheck, SiteEvent } from '../../contracts/site';
import { SiteForm } from './SiteForm';
import { SiteReport, Shot } from './SiteReport';
import { Header } from './Header';
import { App } from './App';
import './site.css';
import './workspace.css';

const endpoint = '/api/site-checks';


function SavedInvestigation({id}:{id:string}) {
  const [demo,setDemo]=useState<boolean>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const stop=new AbortController();
    hasBundledShop(stop.signal).then(found=>{
      if(stop.signal.aborted)return;
      if(found)window.history.replaceState(null,'','?trace');
      setDemo(found);
    }).catch(()=>{if(!stop.signal.aborted)setFailed(true)});
    return ()=>stop.abort();
  },[]);
  if(failed)return <p role="alert">Could not load the project. <a href="?trace">Open projects</a></p>;
  if(demo===undefined)return <p role="status">Loading project…</p>;
  return demo?<App/>:<InvestigationView id={id}/>;
}

export function Home() {
  const params = new URLSearchParams(location.search);
  if(!['projects','site','trace','check','investigation','activity','review','examination','tools','recipes'].some(key=>params.has(key)))return <Welcome/>;
  if(params.has('recipes'))return <Suspense fallback={<p role="status">Opening recipes…</p>}><Recipes/></Suspense>;
  if(params.has('tools'))return <Suspense fallback={<p role="status">Opening toolbox…</p>}><Toolbox/></Suspense>;
  if(!params.has('site')&&!params.has('trace')&&!params.has('check')&&!params.has('investigation')&&!params.has('activity'))return <div className="workbench trace desk"><a className="skip-link" href="#main">Skip to content</a><Header/><main id="main"><ChooseProject/></main></div>;
  if(params.has('investigation')) return params.get('investigation')?<SavedInvestigation id={params.get('investigation')!}/>:<InvestigationList/>;
  if (params.has('trace') || params.has('check')) return <App />;
  return (
    <div className={params.has('site') ? 'workbench site desk' : 'workbench site'}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" className={params.has('site') ? 'website' : 'landing'}>
        {params.has('site') ? <Site id={params.get('site')!} /> : <Suspense fallback={<p role="status">Opening activity…</p>}><Landing history/></Suspense>}
      </main>
    </div>
  );
}

export function Site({ id = '' }: { id?: string }) {
  const [rerun,setRerun]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [check, setCheck] = useState<SiteCheck>();
  const [history, setHistory] = useState<SiteEvent[]>([]);
  const [progress, setProgress] = useState<SiteEvent>();
  async function start(request: NewSiteCheck) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        setError(
          response.status === 409
            ? 'Another check is running. Try again when it finishes.'
            : 'Could not start. Check the address, permission and flow steps.',
        );
        return;
      }
      const data = await response.json();
      if (typeof data.site_check_id !== 'string' || !/^[\w-]+$/.test(data.site_check_id)) throw Error();
      rememberRun('site', data.site_check_id);
      location.assign('?site=' + data.site_check_id);
    } catch {
      setError('Cannot start the check. Check the local Mtool server and retry.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!id) return;
    if (!/^[\w-]+$/.test(id)) {
      setError('Invalid check address.');
      return;
    }
    setHistory([]);
    setProgress(undefined);
    const path = endpoint + '/' + id;
    let closed = false,
      sequence = 0;
    let stream: EventSource | undefined;
    let timer: number;
    let pagesDone = 0;
    async function read() {
      const current = ++sequence;
      clearTimeout(timer);
      try {
        const response = await fetch(path, {cache: 'no-store', signal: AbortSignal.timeout(10000)});
        if (!response.ok) throw Error();
        const data: SiteCheck = await response.json();
        if (closed || current !== sequence) return;
        if (!validReport(data, id)) throw Error();
        setCheck(data);
        setError('');
        if (data.status !== 'running') {
          stream?.close();
          return;
        }
        rememberRun('site', id);
        if (!stream && typeof EventSource !== 'undefined') {
          stream = new EventSource(path + '/events');
          stream.onmessage = (e) => {
            try {
              const event: SiteEvent = JSON.parse(e.data);
              if (event.type === 'done') stream?.close();
              else if (
                typeof event.step === 'string' &&
                Number.isInteger(event.pages_done) &&
                Number.isInteger(event.pages_found)
              )
                { setProgress(event); setHistory(prev=>[event,...prev.slice(0,11)]); }
              if (event.type === 'done' || event.pages_done > pagesDone) {
                pagesDone = event.pages_done;
                void read();
              }
            } catch {
              stream?.close();
            }
          };
          stream.onerror = () => stream?.close();
        }
        timer = window.setTimeout(read, 2500);
      } catch {
        if (!closed && current === sequence) setError('Could not load this check.');
      }
    }
    void read();
    return () => {
      closed = true;
      stream?.close();
      clearTimeout(timer);
    };
  }, [id]);
  return (
    <>
      {id ? (
        <>
          <div className="report-nav">
            <a href="?activity">← Recent checks</a>
            <a href="?site">New website check →</a>
          </div>
          {check && check.status!=='running' && <section className="review-scope" aria-label="Saved website check">
            <p>Saved on {new Date(check.started_at).toLocaleString()}. Screenshots reflect that visit.</p>
            {check.recheck ? <>
              <strong>{check.recheck.project} · {check.recheck.server}</strong>
              <p>{check.recheck.path && <code>{check.recheck.path} · </code>}{check.recheck.status===null
                ? 'No matching response observed. The earlier issue is still unconfirmed.'
                : 'HTTP '+check.recheck.status+' observed in the browser'}</p>
              <div className="source-bar">
                <a href={'?examination='+encodeURIComponent(check.recheck.examination_id)+'#finding-'+encodeURIComponent(check.recheck.problem_id)}>Original finding</a>
                <RecheckButton exam={check.recheck.examination_id} problem={check.recheck.problem_id}/>
              </div>
              <p>A new check starts the project in a fresh copy.</p>
            </> : <button type="button" aria-expanded={rerun} onClick={()=>setRerun(!rerun)}>{rerun?'Cancel fresh check':'Run fresh check'}</button>}
            {rerun && <SiteForm initialUrl={check.url} start={start} busy={busy}/>}
          </section>}
          {!check && !error && <p role="status">Loading check…</p>}
          {check?.status === 'running' && !progress && (
            <div className="processing-status" role="status">Website check running. Waiting for page updates...
              <div className="stream-track" aria-hidden="true"><i /></div>
            </div>
          )}
          {check?.status === 'running' && progress && (
            <p className="live" role="status">
              {progress.step} · {progress.pages_done} done · {progress.pages_found} found{' '}
              <progress
                aria-label="Pages checked"
                max={progress.pages_found || 1}
                value={progress.pages_done}
              />
            </p>
          )}
          {check?.status === 'running' && history.length>0 && <section className="action-log">
            <h2>Recent browser activity</h2>
            {history.map((event,i)=><div className="control-row" key={event.at+i}>
              <time>{new Date(event.at).toLocaleTimeString()}</time>
              <div>{event.step}{event.shot && <Shot src={event.shot} label="Click target" />}</div>
            </div>)}
          </section>}
          {check && <SiteReport check={check} />}
        </>
      ) : (
        <>
          <div className="configure">
            <header>
              <span className="overline">Website diagnostics</span>
              <h1>Check a website</h1>
              <p>
                Find broken links, page errors and accessibility issues.
                <br /> See how pages load and look on mobile.
              </p>
            </header>
            <div className="launch-panel">
              <SiteForm start={start} busy={busy} />
              <LiveWatch onScan={url=>{
                const input=document.querySelector<HTMLInputElement>('.address-entry input[name=url]');
                if(input?.form){
                  input.value=url;
                  const allowed=input.form.querySelector<HTMLInputElement>('input[name=allowed]');
                  if(allowed)allowed.checked=false;
                  input.focus();
                  input.scrollIntoView({block:'center'});
                }
              }}/>
            </div>
            <aside className="site-guide" aria-label="How it works">
              <Globe />
              <h2>How it works</h2>
              <ol>
                <li><b>Discover pages</b><p>Mtool follows links within the site you enter.</p></li>
                <li><b>Check each page</b><p>Look for broken links and page errors. Only flows you add can submit forms.</p></li>
                <li><b>Review the evidence</b><p>Open the report to see affected pages and what to fix.</p></li>
              </ol>
            </aside>
          </div>
        </>
      )}
      {error && (
        <p role="alert">
          {error} {id && <a href={location.href}>Retry</a>}
        </p>
      )}
    </>
  );
}

