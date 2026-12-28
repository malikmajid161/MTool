import {resolve4} from 'node:dns/promises';
import {get} from 'node:https';
import ipaddr from 'ipaddr.js';
import {parse} from 'parse5';

export function publicIPv4(value){
 try{
  const ip=ipaddr.parse(value);
  return ip.kind()==='ipv4' && ip.range()==='unicast' && !/^192\.0\.0\./.test(value);
 }catch{return false}
}
export function allowed(input){
 const url=new URL(input);
 if(input.length>2048||url.protocol!=='https:'||url.username||url.password||url.port||
   !/\.[a-z]{2,}$/i.test(url.hostname)||/\.(local|internal|localhost|lan)$/i.test(url.hostname))throw Error('Use a public HTTPS hostname.');
 url.hash='';
 return url;
}

export function inspect(html,base){
 const queue=[parse(html)],links=new Set(),issues=[];
 const page=new URL(base);
 let title='',h1=0,viewport=false,alt=0,empty=0,lang=false,description=false;
 const ids=new Set();
 let duplicate=0;
 while(queue.length){
   const n=queue.pop();
   for(const child of n.childNodes||[])queue.push(child);
   if(!n.tagName)continue;
   const a=Object.fromEntries(n.attrs.map(v=>[v.name,v.value]));
   if(n.tagName==='html')lang=!!a.lang?.trim();
   if(n.tagName==='title')title=n.childNodes.map(t=>t.value||'').join('').trim().slice(0,150);
   if(n.tagName==='h1')h1++;
   if(n.tagName==='meta'&&a.name?.toLowerCase()==='viewport'&&a.content)viewport=true;
   if(n.tagName==='meta'&&a.name?.toLowerCase()==='description'&&a.content?.trim())description=true;
   if(n.tagName==='img'&&a.alt===undefined)alt++;
   if(n.tagName==='button'&&!n.childNodes.length&&!a['aria-label']&&!a['aria-labelledby'])empty++;
   if(a.id&&ids.has(a.id))duplicate++;
   if(a.id)ids.add(a.id);
   if(n.tagName==='a'&&a.href&&!a.href.startsWith('#')&&a.download===undefined){
     try{
       const u=allowed(new URL(a.href,page).href);
       if(u.origin===page.origin&&u.href!==page.href&&!u.search&&
          !/\/(logout|signout|delete|remove|unsubscribe)(\/|$)|\.(zip|pdf|png|jpg|gif|mp[34]|exe|gz|svg|webp)$/i.test(u.pathname))links.add(u.href);
     }catch{}
   }
 }
 if(!title)issues.push('Missing page title');
 if(!h1)issues.push('No H1 in source HTML');
 if(!lang)issues.push('Missing page language');
 if(!viewport)issues.push('Missing viewport');
 if(!description)issues.push('Missing meta description');
 if(alt)issues.push(alt+' images missing alt');
 if(empty)issues.push(empty+' empty buttons');
 if(duplicate)issues.push(duplicate+' repeated IDs');
 return {title,issues,links:[...links]};
}

function read(url,ip,signal){
 return new Promise((resolve,reject)=>{
   // Pin the validated address for the connection. Preserve hostname for TLS.
   const req=get(url,{signal,agent:false,family:4,lookup:(_host,_opts,cb)=>cb(null,ip,4),
     headers:{Accept:'text/html','Accept-Encoding':'identity','User-Agent':'Mtool-PageCheck/1.0'}},res=>{
       const status=res.statusCode;
       if(status>=300||!/^text\/html\b/i.test(res.headers['content-type']||'')){
         resolve({status,location:res.headers.location});res.destroy();return;
       }
       const chunks=[];let bytes=0;
       res.on('data',chunk=>{
         bytes+=chunk.length;
         if(bytes>1500000){reject(Error('Page exceeds 1.5 MB'));res.destroy();return}
         chunks.push(chunk);
       });
       res.on('error',()=>reject(Error('Interrupted response')));
       res.on('end',()=>resolve({status,html:Buffer.concat(chunks).toString('utf8')}));
   });
   req.on('error',()=>reject(Error('Page unavailable or timed out')));
 });
}

const recent=new Map();
export default async function scan(req,res){
 res.setHeader('Cache-Control','no-store');
 const body=req.body;
 if(req.method!=='POST'||!req.headers.host||req.headers.origin!=='https://'+req.headers.host||
    !req.headers['content-type']?.startsWith('application/json')||body?.permission!==true||typeof body.url!=='string')
    return res.status(403).json({error:'Confirm permission on the website check screen.'});
 let start,ip;
 try{
   start=allowed(body.url);
   const now=Date.now();
   for(const [k,t] of recent)if(now-t>60000)recent.delete(k);
   if(recent.has(start.hostname)&&now-recent.get(start.hostname)<4000)return res.status(429).json({error:'Wait a few seconds before retrying.'});
   recent.set(start.hostname,now);
   const addresses=await resolve4(start.hostname);
   if(!addresses.length||!addresses.every(publicIPv4))throw Error();
   ip=addresses[0];
 }catch{return res.status(400).json({error:'Unable to resolve a public HTTPS website.'})}
 res.setHeader('Content-Type','application/x-ndjson; charset=utf-8');
 const emit=data=>res.write(JSON.stringify(data)+'\n');
 const pending=new Set([start.href]),deadline=Date.now()+40000;
 const cancel=new AbortController();
 res.on('close',()=>cancel.abort());
 let done=0;
 for(const href of pending){
   if(done>=30||Date.now()>deadline||cancel.signal.aborted)break;
   const url=new URL(href),started=Date.now();
   emit({type:'start',path:url.pathname,done,found:pending.size});
   try{
     const r=await read(url,ip,AbortSignal.any([cancel.signal,AbortSignal.timeout(6000)]));
     const ms=Date.now()-started;
     let info;
     if(r.html!==undefined)info=inspect(r.html,href);
     else if(r.location&&r.status>=300&&r.status<400){
       const next=allowed(new URL(r.location,url).href);
       info=next.origin===start.origin&&!next.search&&!pending.has(next.href)?
        {issues:[],links:[next.href]}:{issues:['Redirect not followed. Check the final HTTPS address.'],links:[]};
     }else info={issues:[r.status>=400?'HTTP '+r.status:'No HTML response'],links:[]};
     for(const link of info.links)pending.add(link);
     emit({type:'page',path:url.pathname,status:r.status,ms,title:info.title,issues:info.issues,found:pending.size});
   }catch{emit({type:'page',path:url.pathname,status:0,issues:['Could not read page within network or size limits']})}
   done++;
   if(done<pending.size)await new Promise(resolve=>setTimeout(resolve,200));
 }
 emit({type:'done',done,found:pending.size});
 res.end();
}
