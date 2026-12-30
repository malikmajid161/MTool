import {useHiddenHistory} from './HistoryControls';
import { useState } from 'react';
import { ReportPicker, useReports, type SavedReport } from './SourceReports';
import { startRemote } from './RemoteCards';
import { examine } from './ExaminationReport';

const key = 'mtool:source-recipes:v1';
function readSaved(): string[] {
  try {
    const links = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(links) ? links.filter(x=>typeof x==='string' && /^\?(review|examination)=[\w-]+$/.test(x)) : [];
  } catch { return []; }
}

export function SourceRecipes({revision, locked, onRunning}: {
  revision:number; locked:boolean; onRunning:(running:boolean)=>void;
}) {
  const hidden = useHiddenHistory();
  const {rows,error} = useReports(revision);
  const [saved, change] = useState(readSaved);
  const [choice, choose] = useState(new URLSearchParams(location.search).get('source'));
  const [issue, warn] = useState('');
  const [started, follow] = useState('');
  const [busy, wait] = useState(false);
  const [remove, confirm] = useState('');
  if (!rows) return <p role="status">Looking for previous source checks…</p>;
  const seen = new Set<string>();
  const sources = rows.filter(r=>r.status==='finished' && (!hidden.has(r.href) || saved.includes(r.href) || choice===r.href) && !seen.has(r.target) && seen.add(r.target));
  const savedRows = saved.map(link=>rows.find(r=>r.href===link)).filter((r):r is SavedReport=>!!r);
  const pick = rows.find(r=>r.href===choice)?.target ?? savedRows[0]?.target;
  const selected = sources.find(r=>r.target===pick) ?? sources[0];
  const pinned = savedRows.find(r=>r.target===selected?.target);
  function save(links:string[]) {
    try {
      localStorage.setItem(key,JSON.stringify(links));
      change(links);
      confirm('');
      warn('');
    } catch { warn('Browser storage is unavailable. Recipe changes could not be saved.'); }
  }
  async function run(source:SavedReport) {
    if (locked || busy) return;
    wait(true); onRunning(true); warn(''); follow('');
    try {
      const href = source.kind==='Folder' ? '?examination='+await examine(source.target,false,true)
        : '?review='+(await startRemote({kind:'github',value:source.target})).id;
      follow(href);
    } catch (e) { warn(e instanceof Error ? e.message : 'Could not start the check.'); }
    finally { wait(false); onRunning(false); }
  }
  return <section className="recipe-source" aria-label="Repeat source checks">
    {error && <p role="alert">{error} Use Refresh recipes to retry.</p>}
    {selected ? <>
      <div className="source-panel">
        <h2>Repeat a source check</h2>
        <p className="source-note">Choose a project, run a fresh check and open the new report. Save the recipe here to reuse it in this browser.</p>
        <div className="source-bar">
          <ReportPicker rows={sources} selected={selected} disabled={locked} onPick={value=>{choose(value);follow('');warn('');confirm('')}}/>
          <a href="?projects">Add project →</a>
        </div>
        <p className="source-note">{selected.target}</p>
        <div className="source-bar">
          <button className="primary" disabled={locked} onClick={()=>run(selected)}>{busy?'Starting check…':'Run source check'}</button>
          {!pinned ? <button disabled={locked} onClick={()=>save([selected.href,...readSaved()])}>Save recipe</button> :
            <span role="status">✓ Recipe saved</span>}
          <a href={selected.href}>Previous report</a>
          <a href="?activity">View history</a>
        </div>
        {started && <div className="run-follow" role="status">Check started. The new report will show progress and findings. <a href={started}>Follow this run</a></div>}
        {issue && <p role="alert">{issue}</p>}
        <div className="recipe-flow">
          <div><strong>1 · Read {selected.kind==='Folder'?'current files':'the default branch'}</strong><p>No project code runs. No AI or file edits.</p></div>
          <div><strong>2 · Check the source</strong><p>Look for issues and check the evidence for each finding.</p></div>
          <div><strong>3 · Review results</strong><p>Open the report to inspect findings and available fixes.</p></div>
        </div>

      </div>
      {!!savedRows.length && <section className="source-panel">
        <h2>Saved source recipes</h2>
        {savedRows.map(r=><div key={r.href} className="saved-source">
          <div><strong>{r.name}</strong> · {r.kind}<p className="source-note">{r.target}</p></div>
          {remove===r.href ? <div className="source-bar">
            Remove this shortcut? Reports stay saved.
            <button disabled={locked} onClick={()=>save(readSaved().filter(link=>link!==r.href))}>Confirm removal</button>
            <button onClick={()=>confirm('')}>Cancel</button>
          </div> : <div className="source-bar">
            <button disabled={locked || r.target===selected.target} onClick={()=>{choose(r.href);follow('');warn('');document.querySelector('.recipe-source select')?.scrollIntoView?.({block:'center'})}}>{r.target===selected.target?'Selected':'Use recipe'}</button>
            <button disabled={locked} onClick={()=>confirm(r.href)}>Remove</button>
          </div>}
        </div>)}
      </section>}
    </> : !error && <div className="source-panel"><h2>Create a source recipe</h2>
      <p>Check a folder or GitHub repository first. Then save it here to repeat the check without running project code.</p>
      <a href="?projects">Choose a project →</a></div>}
  </section>;
}
