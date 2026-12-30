import {useEffect,useId,useMemo,useRef,useState} from 'react';
import type {CheckListItem} from '../../contracts/evidence';
import type {ExaminationListItem} from '../../contracts/examination';
import type {InvestigationListItem} from '../../contracts/investigation';
import type {SiteCheck} from '../../contracts/site';
import type {ConnectedFolder} from '../../contracts/workspace';
import {request} from './api';
import {hasBundledShop} from './bundled';
import {hosted} from './hosted';
import './jump.css';

export interface Entry {id:string;group:string;title:string;detail?:string;icon?:string;href?:string;run?:()=>void}

const FOLDER='M2 7q0-2 2-2h5l3 3h8q2 0 2 2v8q0 2-2 2H4q-2 0-2-2zM3 11h18';
const GLOBE='M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM2.5 12h19M12 2.5C6.5 8 6.5 16 12 21.5 17.5 16 17.5 8 12 2.5Z';
const REPORT='M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5';
const TRACE='M5 8v8M8 5h7a4 4 0 0 1 4 4v7M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z';
const CASE='M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5';

const when=(date:string)=>{const d=new Date(date);return isNaN(+d)?'':d.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})};
const word=(text:string)=>text.toLowerCase().replaceAll('_',' ');
const safe=(id:unknown):id is string=>typeof id==='string'&&/^[\w-]+$/.test(id);

/** Reads the work that is saved on this computer. A list that fails is counted, not hidden. */
export async function savedWork(signal?:AbortSignal):Promise<{entries:Entry[];failed:number}> {
  const list=async<T,>(url:string)=>{const rows=await request<T[]>(url,{signal});if(!Array.isArray(rows))throw Error('Unexpected list');return rows};
  // The bundled demo has traces of its own. They are not the visitor's work.
  const own=async<T,>(url:string)=>await hasBundledShop(signal)?[]:list<T>(url);
  const parts=await Promise.allSettled([
    request<{folders:ConnectedFolder[]}>('/api/workspace',{signal}).then(({folders})=>folders.filter(f=>safe(f.examination_id)).map((f):Entry=>({id:'folder:'+f.folder,group:'Connected projects',title:f.project,detail:f.folder,icon:FOLDER,href:'?examination='+f.examination_id}))),
    list<ExaminationListItem>('/api/examinations').then(rows=>rows.filter(r=>safe(r.examination_id)).map((r):Entry=>({id:'exam:'+r.examination_id,group:'Project reports',title:r.project,detail:word(r.verdict||r.status)+' · '+when(r.started_at),icon:REPORT,href:'?examination='+r.examination_id}))),
    list<Pick<SiteCheck,'site_check_id'|'url'|'status'|'started_at'>>('/api/site-checks').then(rows=>rows.filter(r=>safe(r.site_check_id)).map((r):Entry=>({id:'site:'+r.site_check_id,group:'Website reports',title:r.url,detail:word(r.status)+' · '+when(r.started_at),icon:GLOBE,href:'?site='+r.site_check_id}))),
    own<CheckListItem>('/api/checks').then(rows=>rows.filter(r=>safe(r.check_id)).map((r):Entry=>({id:'check:'+r.check_id,group:'Traces',title:r.build+' · '+word(r.verdict||r.status),detail:when(r.started_at),icon:TRACE,href:'?check='+r.check_id}))),
    own<InvestigationListItem>('/api/investigations').then(rows=>rows.filter(r=>safe(r.investigation_id)).map((r):Entry=>({id:'case:'+r.investigation_id,group:'Investigations',title:r.summary,detail:word(r.finding||r.status),icon:CASE,href:'?investigation='+r.investigation_id}))),
  ]);
  return {entries:parts.flatMap(p=>p.status==='fulfilled'?p.value:[]),failed:parts.filter(p=>p.status==='rejected').length};
}

export function match(entries:Entry[],query:string) {
  const words=query.toLowerCase().split(/\s+/).filter(Boolean);
  const count=new Map<string,number>();
  const score=(e:Entry)=>words.length&&e.title.toLowerCase().startsWith(words[0])?0:1;
  const hits=entries.map((entry,at)=>({entry,at})).filter(({entry:e})=>{const text=`${e.title} ${e.detail??''} ${e.group}`.toLowerCase();return words.every(w=>text.includes(w))});
  const groups=[...new Set(entries.map(e=>e.group))];
  return hits.sort((a,b)=>groups.indexOf(a.entry.group)-groups.indexOf(b.entry.group)||score(a.entry)-score(b.entry)||a.at-b.at).map(h=>h.entry)
    .filter(e=>{const n=(count.get(e.group)??0)+1;count.set(e.group,n);return n<=(words.length?8:e.group==='Go to'||e.group==='Actions'?9:3)});
}

const mac=typeof navigator!=='undefined'&&/Mac|iPhone|iPad/.test(navigator.platform);

export function Jump({places}:{places:Entry[]}) {
  const dialog=useRef<HTMLDialogElement>(null),field=useRef<HTMLInputElement>(null),box=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[at,setAt]=useState(0);
  const [saved,setSaved]=useState<Entry[]>([]),[state,setState]=useState<'idle'|'loading'|'ready'>('idle'),[failed,setFailed]=useState(0);
  const list=useId();
  const found=useMemo(()=>match([...places.filter(p=>p.group==='Go to'),...saved,...places.filter(p=>p.group!=='Go to')],query),[places,saved,query]);
  const active=found[Math.min(at,found.length-1)];
  const show=()=>{if(dialog.current?.open)return;setQuery('');setAt(0);setOpen(true);dialog.current?.showModal();field.current?.focus()};
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='k'){
        // Another dialog keeps the keyboard while it is open.
        if(document.querySelector('dialog[open]')&&!dialog.current?.open)return;
        e.preventDefault();
        if(dialog.current?.open)dialog.current.close();else show();
      }
    };
    addEventListener('keydown',key);return ()=>removeEventListener('keydown',key);
  },[]);
  useEffect(()=>{
    if(!open||hosted)return;
    const stop=new AbortController();setState('loading');
    void savedWork(stop.signal).then(r=>{if(!stop.signal.aborted){setSaved(r.entries);setFailed(r.failed);setState('ready')}});
    return ()=>stop.abort();
  },[open]);
  useEffect(()=>{box.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({block:'nearest'})},[active?.id]);
  const go=(e:Entry)=>{dialog.current?.close();if(e.run)e.run();else if(e.href)location.assign(e.href)};
  let group='';
  return <>
    <button type="button" className="jump-open" aria-label={mac?'Search ⌘ K':'Search Ctrl K'} aria-keyshortcuts="Control+K Meta+K" title="Search pages and saved work" onClick={show}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5"/></svg>
      <span>Search</span>{' '}<kbd>{mac?'⌘ K':'Ctrl K'}</kbd>
    </button>
    <dialog ref={dialog} className="jump" aria-label="Search Mtool" onClose={()=>setOpen(false)} onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close()}}>
      {open&&<div className="jump-panel">
        <div className="jump-field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5"/></svg>
          <input ref={field} autoFocus type="text" role="combobox" aria-label="Search pages and saved work" aria-expanded="true" aria-controls={list} aria-autocomplete="list" aria-activedescendant={active?list+active.id:undefined}
            placeholder={hosted?'Go to a page':'Search pages, projects and reports'} autoComplete="off" spellCheck={false} value={query}
            onChange={e=>{setQuery(e.target.value);setAt(0)}}
            onKeyDown={e=>{
              const last=found.length-1,now=Math.min(at,last);
              if(e.key==='ArrowDown'){e.preventDefault();setAt(now>=last?0:now+1)}
              else if(e.key==='ArrowUp'){e.preventDefault();setAt(now<=0?last:now-1)}
              else if(e.key==='Enter'&&active&&!e.nativeEvent.isComposing){e.preventDefault();go(active)}
            }}/>
          <button type="button" onClick={()=>dialog.current?.close()} aria-label="Esc Close search"><kbd>Esc</kbd></button>
        </div>
        <div className="jump-list" id={list} role="listbox" aria-label="Results" ref={box}>
          {found.map(e=>{const first=e.group!==group;group=e.group;return <div key={e.id} role="presentation">
            {first&&<p role="presentation">{e.group}</p>}
            <div id={list+e.id} role="option" aria-selected={e.id===active?.id} onMouseMove={()=>{const i=found.indexOf(e);if(i!==at)setAt(i)}} onClick={()=>go(e)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={e.icon}/></svg><span>{e.title}</span>{e.detail&&<small>{e.detail}</small>}
            </div>
          </div>})}
        </div>
        <p className="jump-note" role="status">{state==='loading'?'Loading saved work…':!found.length?`Nothing matches “${query.trim()}”.`:failed?'Some saved work could not be loaded.':''}</p>
      </div>}
    </dialog>
  </>;
}
