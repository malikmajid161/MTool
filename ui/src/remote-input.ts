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

async function load(url:string,limit:number,html=false){
 let res:Response;
 try{res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000)})}
 catch{throw Error(html?'Could not read this page. Try the final HTTPS URL. If the site blocks browser access, use Paste HTML.':'GitHub did not respond. Check your connection and retry.')}
 if(!res.ok)throw Error(html?'Website returned HTTP '+res.status:res.status===404?'Public repository or file not found.':res.status===403||res.status===429?'GitHub access limited. Try again later.':'GitHub returned HTTP '+res.status);
 if(html&&!res.headers.get('content-type')?.includes('text/html'))throw Error('The URL did not return an HTML page.');
 const reader=res.body?.getReader();
 if(!reader)throw Error('Empty response.');
 const decoder=new TextDecoder();
 let size=0,text='';
 while(true){
   const next=await reader.read();
   if(next.done)return text+decoder.decode();
   size+=next.value.length;
   if(size>limit){await reader.cancel();throw Error('Response too large. Choose a smaller page or repository.')}
   text+=decoder.decode(next.value,{stream:true});
 }
}
export const pageSource=(url:string)=>load(webAddress(url),1000000,true);
export async function fromGitHub(input:string){
 const slug=repository(input);
 const root='https://api.github.com/repos/'+slug;
 const tree=JSON.parse(await load(root+'/git/trees/HEAD?recursive=1',4000000));
 if(!Array.isArray(tree.tree)||!/^[a-f0-9]{40}$/.test(tree.sha))throw Error('Unexpected GitHub response.');
 const list=tree.tree.filter((f:{type:string;size:number;path:string})=>f.type==='blob'&&f.size<=500000&&typeof f.path==='string'&&/\.(html?|json|js|ts|tsx|jsx|css|py|txt)$/i.test(f.path)&&!/(^|\/)(node_modules|dist|build|vendor|\.git|\.\.)(\/|$)|lock\.json$|\.min\.js$/i.test(f.path));
 if(!list.length)throw Error('No supported source files under 500 KB found in this repository.');
 const selected=list.slice(0,5);
 const files=await Promise.all(selected.map(async(f:{path:string;sha:string})=>{
   if(!/^[a-f0-9]{40}$/.test(f.sha))throw Error('Invalid file reference.');
   const blob=JSON.parse(await load(root+'/git/blobs/'+f.sha,800000));
   if(blob.encoding!=='base64'||blob.sha!==f.sha)throw Error('GitHub file could not be read.');
   return new File([Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0))],f.path);
 }));
 return {files,slug,total:list.length,truncated:tree.truncated};
}
