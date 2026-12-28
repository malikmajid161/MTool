import {inspectDocuments} from './fileScope';
export function repository(raw:string){
 const slug=raw.trim().replace(/^(?:https:\/\/)?github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'');
 if(!/^[a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100}$/i.test(slug)||/\/\.+$/.test(slug))
   throw Error('Enter owner/repository or a public GitHub repository URL.');
 return slug;
}
export function webAddress(raw:string){
 const text=raw.trim();
 let url:URL;
 try{url=new URL(text.includes(':')?text:'https://'+text)}catch{throw Error('Enter a valid HTTPS website address.')}
 if(url.protocol!=='https:'||url.port||url.username||url.password||!/\.[a-z]{2,}$/i.test(url.hostname)||/\.(local|internal|localhost|lan)$/i.test(url.hostname))
   throw Error('Enter a public HTTPS domain without credentials or a custom port.');
 url.hash='';
 return url.href;
}

type Progress=(text:string)=>void;
type TreeEntry={path:string;type:string;sha:string;size:number;mode:string};
async function read(url:string,limit:number,signal:AbortSignal){
 const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
 if(!r.ok||!r.body)throw Error(r.status===404?'Repository or file not found.':r.status===403||r.status===429?'GitHub rate limit or access denied.':'GitHub HTTP '+r.status);
 const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let text='',size=0;
 while(true){
   const next=await reader.read();
   if(next.done)return text+decoder.decode();
   size+=next.value.length;
   if(size>limit){await reader.cancel();throw Error('Response exceeds browser memory budget.')}
   text+=decoder.decode(next.value,{stream:true});
 }
}

export async function scanRepository(input:string,progress:Progress,signal:AbortSignal,markup?:(html:string)=>string[]){
 const slug=repository(input);
 const root='https://api.github.com/repos/'+slug;
 const json=async(path:string)=>JSON.parse(await read(root+path,18000000,signal));
 progress('Finding the default branch…');
 const commit=await json('/commits/HEAD');
 const hash=(s:string)=>{if(!/^[a-f0-9]{40}$/.test(s))throw Error('Invalid GitHub revision.');return s};
 const revision=hash(commit.sha),treeURL='/git/trees/'+hash(commit.commit.tree.sha);
 progress('Listing tracked files…');
 const initial=await json(treeURL+'?recursive=1');
 let entries:TreeEntry[]=initial.tree;
 if(initial.truncated){
   entries=[];
   const pending=[{url:treeURL,dir:''}];
   while(pending.length){
     const {url,dir}=pending.pop()!;
     progress('Listing folders · '+entries.length+' files found');
     const page=await json(url);
     if(page.truncated)throw Error('GitHub returned an incomplete directory listing. Scan stopped.');
     for(const item of page.tree){
       const path=dir+item.path;
       if(item.type==='tree')pending.push({url:'/git/trees/'+hash(item.sha),dir:path+'/'});
       else entries.push({...item,path});
     }
   }
 }
 const known=new Set<string>();
 for(const entry of entries){
   const parts=entry.path.split('/');
   while(parts.length){known.add(parts.join('/'));parts.pop()}
 }
 const files=entries.filter(f=>f.type!=='tree');
 const lines:string[]=[],issues:string[]=[];
 let next=0,checked=0,skipped=0,failed=0;
 async function worker(){
   while(next<files.length){
     signal.throwIfAborted();
     const i=next++,f=files[i],path=f.path;
     let reason='';
     if(f.type!=='blob'||f.mode==='120000')reason='submodule or symbolic link';
     else if(f.size>2000000)reason='over 2 MB';
     else if(/\.(png|jpe?g|webp|avif|gif|ico|pdf|zip|gz|woff2?|ttf|mp[34]|exe|dll|wasm|bin|mov|webm|jar|class|so|sqlite)$/i.test(path))reason='binary asset';
     if(reason){lines[i]='Skipped · '+path+' · '+reason;skipped++;continue}
     progress((checked+skipped+failed)+' / '+files.length+' · '+path);
     try{
       const text=await read('https://raw.githubusercontent.com/'+slug+'/'+revision+'/'+path.split('/').map(encodeURIComponent).join('/'),2000000,signal);
       if(text.includes('\0')||text.startsWith('version https://git-lfs.github.com/spec/')){
         skipped++;lines[i]='Skipped binary or LFS pointer · '+path;continue;
       }
       const notes:string[]=[];
       if(/^(<<<<<<< |>>>>>>> )/m.test(text))notes.push('Possible merge conflict');
       if(/\.json$/i.test(path)){try{JSON.parse(text)}catch{notes.push('Invalid JSON')}}
       if(/\.html?$/i.test(path)&&markup){try{notes.push(...markup(text))}catch{notes.push('No HTML markup')}}
       if(/\.css$/i.test(path)&&/outline\s*:\s*(none|0)\s*[;}]/i.test(text))notes.push('Check keyboard focus styling');
       let coverage='conflict markers only';
       if(/\.md$/i.test(path)){
         const result=inspectDocuments(new Map([[path,text]]),known);
         coverage='Markdown · '+result.links+' relative links'+(/(^|\/)SKILL\.md$/.test(path)?' · skill metadata':'');
         notes.push(...result.issues.map(x=>'line '+x.line+' · '+x.reason));
       }else if(/\.json$/i.test(path))coverage='JSON syntax';
       else if(/\.html?$/i.test(path)&&markup)coverage='HTML markup';
       else if(/\.css$/i.test(path))coverage='CSS outline rule';
       issues.push(...notes.map(note=>path+' · '+note));
       lines[i]=path+' · '+(text?text.split('\n').length:0)+' lines · '+coverage;
       checked++;
     }catch(e){
       signal.throwIfAborted();
       failed++;lines[i]='Unread · '+path+' · '+(e instanceof Error?e.message:'Read failed');
     }
   }
 }
 await Promise.all(Array.from({length:4},worker));
 return {slug,revision,checked,skipped,failed,total:files.length,issues,lines};
}

export async function scanSite(input:string,progress:Progress,signal:AbortSignal){
 const url=webAddress(input);
 progress('Connecting to '+new URL(url).hostname);
 const r=await fetch('/api/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,permission:true}),signal});
 if(!r.ok||!r.body)throw Error((await r.json().catch(()=>null))?.error||'Website scanner unavailable.');
 const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
 let buffer='',summary='',readable=0;
 const lines:string[]=[],issues:string[]=[];
 while(true){
   const chunk=await reader.read();
   if(chunk.done)break;
   buffer+=chunk.value;
   const events=buffer.split('\n');buffer=events.pop()!;
   for(const line of events){
     if(!line)continue;
     const e=JSON.parse(line);
     if(e.type==='start')progress(e.done+' of '+e.found+' discovered pages processed - '+e.path);
     if(e.type==='page'){
       if(typeof e.title==='string')readable++;
       lines.push([e.status?'HTTP '+e.status:'Unread',e.path,e.title,e.ms!=null?e.ms+' ms':''].filter(Boolean).join(' - '));
       for(const note of e.issues)issues.push(e.path+' - '+note);
     }
     if(e.type==='done'){
       summary=new URL(url).hostname+' - '+readable+' HTML pages read, '+e.done+' of '+e.found+' URLs processed';
       if(e.found>e.done)issues.push('Scan limit reached. '+(e.found-e.done)+' URLs remain unchecked.');
     }
   }
 }
 if(!summary)throw Error('Scan interrupted before the final report. Please retry.');
 return {summary,lines,issues};
}
