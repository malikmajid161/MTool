import {useState} from 'react';
import {inspectDocuments,scope} from './fileScope';

async function inspect(files:File[]){
 files=files.filter(file=>!file.webkitRelativePath.split("/").includes(".git"));
 const paths=files.map(f=>f.webkitRelativePath.split('/').slice(1).join('/')||f.name);
 const known=new Set(paths);
 for(const path of paths){
   const parts=path.split('/');
   while(parts.length>1){parts.pop();known.add(parts.join('/'));}
 }
 const rows=scope(paths);
 const docs=new Map<string,string>();
 const skipped:string[]=[];
 let size=0;
 for(const [i,row] of rows.entries()){
   if(row.kind!=='document')continue;
   const file=files[i];
   if(file.size>=500000 || size+file.size>5000000 || docs.size>=200){skipped.push(row.path);continue;}
   try {docs.set(row.path,await file.text());size+=file.size;}catch{skipped.push(row.path);}
 }
 return {rows,docs,skipped,...inspectDocuments(docs,known)};
}

export function FileScope({remote=false}:{remote?:boolean}){
 const [result,set]=useState<Awaited<ReturnType<typeof inspect>>>();
 const [busy,wait]=useState(false);
 return <section className="review-scope" aria-label="Review coverage">
   <strong>Before you scan</strong>
   <p>Static checks cover selected web, Python, PHP, Ruby and SQL files under 500 KB. At most 5,000 files are read. Markdown, Go, Rust and Java are outside this source scan. {remote?'GitHub file types are unknown until download. Project code will not run.':'C# source reading requires a Unity project.'}</p>
   <details><summary>Check file types and Markdown locally</summary>
     <p>Eligible source extensions · js, mjs, cjs, ts, mts, tsx, jsx, vue, svelte, html, ejs, hbs, css, scss, json, sql, py, php, rb. Reading source does not run language tests.</p>
     <p>Choose a project folder on this device. Only Markdown text is read here. Nothing is uploaded. Source eligibility is estimated by extension, before size and folder exclusions.</p>
     <label>Local folder inventory<input type="file" {...{webkitdirectory:''}} multiple disabled={busy} onChange={async e=>{
       const files=Array.from(e.target.files??[]);
       set(undefined);wait(true);
       try{set(await inspect(files))}finally{wait(false)}
     }}/></label>
     {busy && <p role="status">Reading file names and Markdown…</p>}
     {result && <>
       <p role="status">{result.rows.length} files listed · {result.docs.size} Markdown files checked · {result.links} relative links · {result.issues.length} findings</p>
       <p>Checks include SKILL.md name and description, simple relative paths and conflict markers. No external links, anchors, runtime behavior or instruction quality checked.</p>
       {result.issues.map((x,i)=><p key={i}><code>{x.file}:{x.line}</code> · {x.reason}</p>)}
       {result.skipped.length>0&&<p>{result.skipped.length} Markdown files skipped due to read errors or limits (200 files, under 500 KB each, 5 MB total).</p>}
       {(['source','outside','document'] as const).map(kind=>{
         const files=result.rows.filter(x=>x.kind===kind);
         return files.length?<details key={kind}><summary>{{source:'Eligible extensions',outside:'Other files outside this source list',document:'Markdown'}[kind]} · {files.length}</summary>
           {files.slice(0,100).map(x=><p key={x.path}><code>{x.path}</code>{kind==='document'&&!result.docs.has(x.path)?' · skipped':''}</p>)}
           {files.length>100&&<p>Showing the first 100 files.</p>}</details>:null;
       })}
     </>}
   </details>
 </section>
}
