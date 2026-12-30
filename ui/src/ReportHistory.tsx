import { useState } from 'react';
import { useReports } from './SourceReports';
import { HistoryControls, useHiddenHistory } from './HistoryControls';

export function ReportHistory() {
  const [version, refresh] = useState(0);
  const [query, search] = useState('');
  const [count, show] = useState(6);
  const hidden = useHiddenHistory();
  const {rows, error} = useReports(version);
  const matches = rows?.filter(r=>!hidden.has(r.href) &&
    [r.name,r.kind,r.target,r.summary,r.status].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="source-panel report-history" aria-label="Project history">
    <div className="source-bar"><h1>Project history</h1>
      <button disabled={!rows} onClick={()=>refresh(v=>v+1)}>Refresh history</button>
    </div>
    <p className="source-note">Folder and GitHub checks, including source recipes. Open a report to see what ran or investigate a specific finding.</p>
    {error && <p role="alert">{error}</p>}
    {!rows ? <p role="status">Loading history…</p> : <>
      <div className="source-bar history-tools">
        <input type="search" aria-label="Find a project report" placeholder="Search projects, issues or status" value={query} onChange={e=>{search(e.target.value);show(6)}}/>
        <HistoryControls label="project history" ids={rows.filter(r=>r.status!=='running').map(r=>r.href)}/>
      </div>
      {!matches?.length && <p>{query ? 'No matching reports.' : 'No reports in this list.'} <a href="?projects">Check a project →</a></p>}
      {matches?.slice(0,count).map(r=><article key={r.href} className="history-record">
        <div>
          <a href={r.href}><strong>{r.name}</strong></a>
          <div className="history-meta">{r.kind} · {new Date(r.at).toLocaleString()} · {r.status}</div>
          <p>{r.summary}</p>
        </div>
        <div className="history-links">
          <a href={r.href}>{r.status==='running'?'Follow run':'Open report'}</a>
          {r.status==='finished' && <>
            <a href={'?investigation&source='+encodeURIComponent(r.href)}>Investigate</a>
            <a href={'?recipes&source='+encodeURIComponent(r.href)}>Repeat check</a>
          </>}
        </div>
      </article>)}
      {matches && matches.length>count && <button onClick={()=>show(count+10)}>Show older reports</button>}
    </>}
  </section>;
}
