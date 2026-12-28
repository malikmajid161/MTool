const extensions=new Set('js mjs cjs ts mts tsx jsx vue svelte html ejs hbs css scss json sql py php rb go rs java kt cs c cc cpp h dart swift sh yml yaml toml'.split(' '));
export function scope(paths:string[]){
 return paths.map(path=>{
   const name=path.split('/').pop()!;
   const ext=name.includes('.')?name.split('.').pop()!:'';
   const kind=/\.md$/i.test(name)?'document':extensions.has(ext)&&!/^package-lock|^\.env/.test(name)?'source':'outside';
   return {path,kind};
 });
}

export function inspectDocuments(files:Map<string,string>,paths=new Set(files.keys())){
 const issues:{file:string;line:number;reason:string}[]=[];
 let links=0;
 for(const [file,text] of files){
   const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);
   const issue=(line:number,reason:string)=>issues.push({file,line,reason});
   if(/(^|\/)SKILL\.md$/.test(file)){
     const end=lines.indexOf('---',1);
     if(lines[0]!=='---'||end<0)issue(1,'Missing or incomplete metadata block');
     else for(const key of ['name','description']){
       const index=lines.slice(1,end).findIndex(row=>row.startsWith(key+':'));
       const value=index<0?'':lines[index+1].slice(key.length+1).trim();
       if(!value || (/^[>|][-+]?$/.test(value)&&!/^\s+\S/.test(lines[index+2]||'')))issue(1,'Missing '+key);
     }
   }
   let fence='';
   lines.forEach((row,i)=>{
     const marker=/^\s*(`{3,}|~{3,})/.exec(row)?.[1];
     if(marker){if(!fence)fence=marker;else if(marker.startsWith(fence))fence='';return;}
     if(fence)return;
     if(/^<{7} /.test(row))issue(i+1,'Possible unresolved merge conflict');
     for(const match of row.replace(/`[^`]*`/g,'').matchAll(/\]\(([^\s)]+)\)/g)){
       const path=match[1].split(/[?#]/)[0];
       if(!path||/^(?:[a-z]+:|\/)/i.test(path))continue;
       links++;
       const parts=file.split('/').slice(0,-1);
       let outside=false;
       for(const part of path.split('/')){
         if(part==='..'){if(!parts.length)outside=true;parts.pop();}
         else if(part&&part!=='.')try{parts.push(decodeURIComponent(part))}catch{outside=true;}
       }
       if(outside||!paths.has(parts.join('/')))issue(i+1,'Local target not found in selection: '+path);
     }
   });
 }
 return {links,issues};
}
