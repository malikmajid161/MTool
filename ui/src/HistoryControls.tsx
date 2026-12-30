import { useMemo, useState, useSyncExternalStore } from 'react';

const key = 'mtool:hidden-history:v1';
const change = 'mtool:history-changed';
function snapshot() {
  try { return localStorage.getItem(key) || '[]'; } catch { return '[]'; }
}
function parse(value:string):Set<string> {
  try {
    const items = JSON.parse(value);
    if (Array.isArray(items)) return new Set(items.filter(i=>typeof i==='string'));
  } catch { /* Invalid saved filters should never hide a report. */ }
  return new Set();
}
function listen(update:()=>void) {
  window.addEventListener('storage',update);
  window.addEventListener(change,update);
  window.addEventListener('pageshow',update);
  return ()=>{
    window.removeEventListener('storage',update);
    window.removeEventListener(change,update);
    window.removeEventListener('pageshow',update);
  };
}

export function useHiddenHistory() {
  const value = useSyncExternalStore(listen,snapshot,snapshot);
  return useMemo(()=>parse(value),[value]);
}

// Only hide the identifiers the user saw at confirmation time. Running checks and future reports stay visible.
export function HistoryControls({ids, label}: {ids:string[]; label:string}) {
  const hidden = useHiddenHistory();
  const [pending,confirm] = useState<string[]>();
  const [error,fail] = useState(false);
  const active = ids.filter(id=>!hidden.has(id));
  const cleared = ids.filter(id=>hidden.has(id));
  function update(items:string[],hide:boolean) {
    const current = parse(snapshot());
    for (const id of items) {
      if (hide) current.add(id);
      else current.delete(id);
    }
    try {
      localStorage.setItem(key,JSON.stringify([...current]));
      window.dispatchEvent(new Event(change));
      confirm(undefined);
      fail(false);
    } catch { fail(true); }
  }
  if (!ids.length) return null;
  return <div className="history-actions">
    {pending ? <>
      <p>Hide {pending.length} {label} {pending.length===1?'entry':'entries'} in this browser? Reports, recipes and project files stay intact. You can restore the list here.</p>
      <button onClick={()=>update(pending,true)}>Confirm clear</button>
      <button onClick={()=>confirm(undefined)}>Cancel</button>
    </> : <>
      {!!active.length && <button onClick={()=>confirm(active)}>Clear history</button>}
      {!!cleared.length && <><span role="status">{cleared.length} hidden</span><button onClick={()=>update(cleared,false)}>Restore history</button></>}
    </>}
    {error && <p role="alert">Could not save this change. Check browser storage and retry.</p>}
  </div>;
}
