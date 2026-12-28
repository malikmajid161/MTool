import type {HealthProblem} from '../../contracts/health';

type Entry={path:string; size:number; text?:()=>Promise<string>};
function explain({path,size}:Entry) {
  const name=path.split('/').at(-1)!;
  if (/^\.env/.test(name)) return 'Environment configuration · excluded by the source reader. Values are not displayed.';
  if (/^(package-lock|pnpm-lock)/.test(name)) return 'Dependency lockfile · excluded from source reading.';
  if (/\.md$/i.test(name)) return 'Markdown document · separate document rules may apply. This report does not confirm individual pages.';
  if (/\.pdf$/i.test(name)) return 'PDF document · page text and images were not analyzed.';
  if (/\.pptx?$/i.test(name)) return 'PowerPoint presentation · slides were not analyzed.';
  if (name==='.gitignore') return 'Git exclusion rules · outside the source file types.';
  if (name==='requirements.txt') return 'Python dependency list · not counted as program source.';
  if (/\.kiro$/i.test(name)) return 'Kiro configuration · outside the source file types.';
  if (/\.txt$/i.test(name)) return 'Plain text · outside the source file types.';
  if (size>=500000) return 'At or above the 500 KB source limit.';
  return 'Not in the recorded source list. The report does not specify why.';
}

export async function auditFiles(read:string[], problems:HealthProblem[], entries:Entry[]) {
  const files=new Map(entries.map(e=>[e.path,e]));
  const included=new Set(read);
  const excluded=entries.filter(e=>!included.has(e.path)).map(e=>({path:e.path,size:e.size,reason:explain(e)}));
  const missing=read.filter(p=>!files.has(p));
  const checks:{title:string;state:string;detail:string}[]=[];
  let bytes=0;
  for(const p of problems){
    const title=p.title;
    const large=/^\d+ files? (have|has) more than 500 lines$/.test(title);
    const swallowed=title==='An error is caught and thrown away';
    if ((!large&&!swallowed)||!p.place) {
      checks.push({title,state:'Unconfirmed',detail:'No independent rule for this claim. Review the original evidence.'});
      continue;
    }
    for(const {file,line} of [p.place,...p.more_places]){
      const entry=files.get(file);
      let detail=file+':'+line;
      let state='Unconfirmed';
      if(entry?.text && included.has(file) && entry.size<500000 && bytes+entry.size<=5000000){
        bytes+=entry.size;
        try {
          const lines=(await entry.text()).split(/\r?\n/);
          if(large){
            state=lines.length>500?'Matches':'Differs';
            detail=file+' · '+lines.length+' lines counted, threshold 500';
          } else {
            const row=lines[line-1];
            const match=row && !/^\s*(?:\/\/|\*)/.test(row) && /\bcatch\s*(?:\([^)]*\)\s*)?\{\s*\}/.test(row);
            state=match?'Matches':'Unconfirmed';
            if (!match && row && /^\s*catch\s*\{\s*\w/.test(row)) state='Differs';
            detail+=match?' · empty catch pattern on this line':' · empty catch pattern not reproduced on this line';
          }
        } catch {detail+=' · read failed';}
      } else detail+=' · file unavailable or outside the comparison limits';
      checks.push({title,state,detail});
    }
  }
  return {excluded,missing,checks};
}
