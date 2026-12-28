import { DisclosureIcon } from './DisclosureIcon';
import {useState} from 'react';
import {post} from './api';
type Graph={nodes:string[];edges:{from:string;to:string;line:number}[];externals:string[];unresolved:{from:string;spec:string;line:number}[];dynamic:{from:string;line:number}[];orphans:string[];cycles:string[][];hubs:{file:string;importers:number}[];truncated:boolean};
export function ContextGraph({folder}:{folder:string}){
 const [graph,setGraph]=useState<Graph>(),[busy,setBusy]=useState(false),[error,setError]=useState(false),[query,setQuery]=useState('');
 const match=(text:string)=>text.toLowerCase().includes(query.toLowerCase());
 async function load(){setBusy(true);setError(false);try{const g=await post<Graph>('/api/context',{folder});if(!g||!['nodes','edges','externals','unresolved','dynamic','orphans','cycles','hubs'].every(k=>Array.isArray(g[k as keyof Graph])))throw Error();if(![g.nodes,g.externals,g.orphans].every(a=>a.every(v=>typeof v==='string'))||!g.edges.every(e=>typeof e.from==='string'&&typeof e.to==='string'&&Number.isInteger(e.line))||!g.hubs.every(h=>typeof h.file==='string'&&Number.isInteger(h.importers))||!g.cycles.every(c=>Array.isArray(c)&&c.every(f=>typeof f==='string'))||!g.unresolved.every(e=>typeof e.from==='string'&&typeof e.spec==='string'&&Number.isInteger(e.line))||!g.dynamic.every(e=>typeof e.from==='string'&&Number.isInteger(e.line))||typeof g.truncated!=='boolean')throw Error();setGraph(g)}catch{setError(true)}finally{setBusy(false)}}
 return <details className="local-tool"><summary><DisclosureIcon name="branch"/>File relationships</summary>
 <p>Follow imports between JavaScript, TypeScript and Python files. Other languages have no resolved relationships in this view.</p>
 <button disabled={busy} onClick={load}>{busy?'Reading imports…':graph?'Refresh relationships':'Read file relationships'}</button>
 {error&&<p role="alert">Could not read file relationships. Check the folder and retry.</p>}
 {graph&&<><p role="status">{graph.nodes.length} files · {graph.edges.length} resolved imports</p>
 {graph.truncated&&<p>Partial scan. Files and relationships may be missing.</p>}
 <label>Find a file or import<input value={query} onChange={e=>setQuery(e.target.value)}/></label>
 <details><summary>Shared files ({graph.hubs.length})</summary>{graph.hubs.filter(h=>match(h.file)).slice(0,100).map(h=><p key={h.file}><code>{h.file}</code> · {h.importers} importers</p>)}</details>
 <details><summary>Import cycles ({graph.cycles.length})</summary>{graph.cycles.filter(c=>match(c.join(" "))).slice(0,100).map((c,i)=><p key={i}>{c.join(' → ')}</p>)}</details>
 <details><summary>Import evidence</summary><div className="relationship-list">{graph.edges.filter(e=>match(e.from+' '+e.to)).slice(0,100).map((e,i)=><p key={i}><code>{e.from}:{e.line}</code> imports <code>{e.to}</code></p>)}</div><p>Showing up to 100 matching import statements.</p></details>
 <details><summary>Unresolved and dynamic imports</summary>{graph.unresolved.filter(e=>match(e.from+' '+e.spec)).slice(0,100).map((e,i)=><p key={i}>{e.from}:{e.line} → {e.spec}</p>)}<p>{graph.dynamic.length} computed imports were not followed.</p></details>
 <details><summary>Files with no incoming import ({graph.orphans.length})</summary><p>Entry points and convention-loaded files can appear here. This does not establish that a file is unused.</p>{graph.orphans.filter(match).slice(0,100).map(f=><p key={f}><code>{f}</code></p>)}</details>
 </>}
 </details>
}
