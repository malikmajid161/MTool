import { HistoryControls, useHiddenHistory } from './HistoryControls';
import {ReportHistory} from './ReportHistory';
import { hasBundledShop } from './bundled';
import { useEffect, useState } from 'react';
import { verdictNames } from './CheckResult';
import './landing.css';
type Report = {
  status: 'running' | 'finished' | 'error';
  label: string;
  title?: string;
  counts?: { pages: number; problems: number; warnings: number };
  verdict?: string;
  href: string;
  summary: string;
  started_at: string;
};

export function Recent({
  local,
  onLatest,
}: {
  local: boolean;
  onLatest: (item: Report | undefined) => void;
}) {
  const hidden = useHiddenHistory();
  const [items, setItems] = useState<Report[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState('');
  const [titles,setTitles]=useState<Record<string,string>>({});
  const [expanded, setExpanded] = useState(false);
  const searchAll=expanded || !!query.trim();
  useEffect(()=>{
    if(local || !items)return;
    const c=new AbortController();
    const queue=(searchAll?items:items.slice(0,3)).filter(item=>!item.title && item.status==='finished');
    async function load(){
      while(queue.length && !c.signal.aborted){
        const item=queue.shift()!;
        const id=item.href.slice('?site='.length);
        try {
          const r=await fetch('/api/site-checks/'+id,{signal:c.signal});
          if(!r.ok)continue;
          const report=await r.json();
          if(report?.site_check_id!==id || !Array.isArray(report.pages))continue;
          const title=report.pages.find((page:{url:string})=>page?.url===item.label)?.title;
          if(!c.signal.aborted && typeof title==='string' && title.trim())
            setTitles(old=>({...old,[item.href]:title.trim()}));
        } catch { /* Keep the saved address if an individual report is unavailable. */ }
      }
    }
    void load();
    void load();
    return ()=>c.abort();
  },[items,local,searchAll]);
  const visible = items?.filter(item=>!hidden.has(item.href));
  const matches = visible?.filter((item) =>
    (
      (item.title || titles[item.href] || '') + ' ' + item.label +
      ' ' +
      item.summary +
      ' ' +
      item.status +
      ' ' +
      (item.verdict ?? '')
    )
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      if (local && (await hasBundledShop(controller.signal)))
        return Response.json([]);
      return fetch(local ? '/api/checks' : '/api/site-checks', {
        signal: controller.signal,
      });
    })()
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!Array.isArray(data)) throw Error();
        const reports = data.map((item) => {
          const id = local ? item?.check_id : item?.site_check_id;
          const label = local ? item?.build : item?.url;
          if (
            typeof id !== 'string' ||
            !/^[\w-]+$/.test(id) ||
            typeof label !== 'string' ||
            !['running', 'finished', 'error'].includes(item.status) ||
            typeof item.summary !== 'string' ||
            typeof item.started_at !== 'string' ||
            !Number.isFinite(Date.parse(item.started_at))
          )
            throw Error();
          return {
            status: item.status,
            counts:
              !local &&
              ['pages', 'problems', 'warnings'].every(
                (k) =>
                  Number.isSafeInteger(item.counts?.[k]) && item.counts[k] >= 0,
              )
                ? item.counts
                : undefined,
            verdict:
              local &&
              typeof item.verdict === 'string' &&
              Object.hasOwn(verdictNames, item.verdict)
                ? verdictNames[item.verdict as keyof typeof verdictNames]
                : undefined,
            label,
            title: !local && typeof item.title==='string' ? item.title.trim() : undefined,
            href: (local ? '?check=' : '?site=') + id,
            summary: item.summary,
            started_at: item.started_at,
          };
        });
        if (!controller.signal.aborted)
          setItems(
            reports.sort(
              (a, b) =>
                Number(b.status === 'running') - Number(a.status === 'running'),
            ),
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt, local]);
  useEffect(()=>{
    if(!local)onLatest(items?.find(r=>!hidden.has(r.href) && r.status==='finished' && r.counts));
  },[items,hidden,local,onLatest]);
  return (
    <div className="recent">
      <div className="recent-controls" role="group" aria-label={local?'Trace history controls':'Website history controls'}>
        {!!visible?.length && (
          <input
            type="search"
            aria-label={local ? 'Search local traces' : 'Search website checks'}
            placeholder="Name or status"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {matches && matches.length > 3 && (
          <button
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show fewer' : 'View all'}
          </button>
        )}
        <HistoryControls key={String(local)} ids={(items??[]).filter(i=>i.status!=='running').map(i=>i.href)} label={local?'local trace':'website check'}/>
      </div>
      {error ? (
        <p role="alert">
          Could not load checks.{' '}
          <button
            onClick={() => {
              setError(false);
              retry(attempt + 1);
            }}
          >
            Retry
          </button>
        </p>
      ) : !items ? (
        <p role="status">Loading checks…</p>
      ) : !visible?.length ? (
        <p className="empty-history">
          Your first {local ? 'local trace' : 'website report'} will appear
          here.
        </p>
      ) : !matches?.length ? (
        <p role="status">
          No matching checks.{' '}
          <button onClick={() => setQuery('')}>Clear search</button>
        </p>
      ) : (
        <>
          <ul>
            {(expanded ? matches : matches.slice(0, 3)).map((item) => (
              <li key={item.href}>
                <a href={item.href}>
                  <b className="check-identity">{(item.title || titles[item.href]) ?
                    <>{item.title || titles[item.href]}<small>{item.label}</small></> : item.label}</b>{' '}
                  <span>
                    <strong className={item.status}>
                      {item.verdict ??
                        item.status[0].toUpperCase() + item.status.slice(1)}
                    </strong>{' '}
                    {item.summary}
                  </span>{' '}
                  <time dateTime={item.started_at}>
                    {new Date(item.started_at).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </time>{' '}
                  <span>Open →</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const routes = [
  {
    name: 'Analyze a folder',
    href: '?projects',
    description:
      'Check code and dependencies without running your app. Review the findings before starting tests.',
    icon: 'M3 19V5h7l2 3h9v11H3ZM3 10h18',
  },
  {
    name: 'Check a website',
    href: '?site',
    description:
      'Enter a URL you can test. Find broken links, page errors and accessibility issues on desktop and mobile.',
    icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3Q4 12 12 21Q20 12 12 3',
  },
  {
    name: 'Trace a failure',
    href: '?trace',
    description:
      'For configured projects, compare a working case with a failing one across the browser, API and database.',
    icon: 'M2 12h5l3-8 4 16 3-8h5',
  },
  {
    name: 'Open toolbox',
    href: '?tools',
    description:
      'Choose a specific test, see what it needs and inspect its output. Some tools require setup.',
    icon: 'M3 8h18v12H3ZM8 8V4h8v4M3 13h18M10 13v2h4v-2',
  },
];
export function Landing({history=false}:{history?:boolean}={}) {
  const [latest, setLatest] = useState<Report>();
  const [local, setLocal] = useState(false);
  const [help, setHelp] = useState(false);
  return (
    <>
      {history && <ReportHistory/>}
      <div className="intro-line">
        <div>
          {history?<h2>Other checks</h2>:<h1>What can you check?</h1>}
          <p>Mtool finds issues in code and running websites, shows the evidence and suggests what to fix first.</p>
        </div>
        <a href="#activity">
          Recent activity <span aria-hidden="true">↓</span>
        </a>
      </div>
      <div className="overview-grid">
        <nav className="check-options" aria-label="Start a check">
          {routes.map((route) => (
            <a key={route.href} href={route.href}>
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                <path d={route.icon} />
              </svg>
              <span>
                <strong>{route.name}</strong>
                <span>{route.description}</span>
              </span>
              <span className="go-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 5l7 7-7 7"/>
                </svg>
              </span>
            </a>
          ))}
        </nav>
        <aside className="last-check">
          <h2>Latest website report</h2>
          {latest?.counts ? (
            <>
              <a className="last-url" href={latest.href}>
                {latest.label}
              </a>
              <time dateTime={latest.started_at}>
                {new Date(latest.started_at).toLocaleString()}
              </time>
              <dl>
                {Object.entries({
                  Pages: latest.counts.pages,
                  Problems: latest.counts.problems,
                  Warnings: latest.counts.warnings,
                }).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p>{latest.summary}</p>
              <a href={latest.href}>Open full report →</a>
            </>
          ) : (
            <p>
              Run a website check to see page counts, problems and warnings
              here.
            </p>
          )}
          <div className="reader">
            <button
              aria-expanded={help}
              aria-controls="reading-guide"
              onClick={() => setHelp(!help)}
            >
              How to read a report{' '}
              <span aria-hidden="true">{help ? '−' : '+'}</span>
            </button>
            <div id="reading-guide" hidden={!help}>
              <p>
                <strong>Evidence</strong> shows what a check observed. A source
                finding may still need a live test.
              </p>
              <p>
                <strong>Skipped or blocked</strong> means the check did not run.
                Look for the reason before relying on the result.
              </p>
              <p>
                <strong>Suggested changes</strong> explain what to try. For a
                supported trace, test the change and confirm whether restoring
                the original code brings the failure back.
              </p>
            </div>
          </div>
          <p className="consent">
            Mtool applies a fix only after you approve the plan.
          </p>
        </aside>
      </div>
      <section id="activity" className="activity">
        <h2>Recent activity</h2>
        <div className="switcher" role="group" aria-label="Report type">
          <button aria-pressed={!local} onClick={() => setLocal(false)}>
            Website checks
          </button>
          <button aria-pressed={local} onClick={() => setLocal(true)}>
            Local traces
          </button>
        </div>
        <Recent onLatest={setLatest} local={local} key={String(local)} />
      </section>
    </>
  );
}
