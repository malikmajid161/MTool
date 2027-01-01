import {execFile} from 'node:child_process';
import {readFile,writeFile,rm,realpath} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {promisify} from 'node:util';
import type {BehaviorProof} from '../../contracts/examination.ts';
import {workingCopy} from './run-parts.ts';

const execute=promisify(execFile);
const unknown=(message:string):BehaviorProof=>({status:'unverified',checks:[],message});

// A source-rule retest alone never establishes a user-visible outcome.
// Run only for trusted local examinations with project execution enabled.
export async function checkBehavior(root:string,file:string,before:string|null,after:string,allowed:boolean):Promise<BehaviorProof>{
  if(!allowed)return unknown('Project execution was disabled. Run the behavior check in a trusted checkout.');
  try {
    const manifest=await readFile(join(root,'mtool.manifest.json'),'utf8').catch(()=>null);
    if(!manifest)return unknown('No project acceptance manifest was available.');
    const checks=JSON.parse(manifest).acceptance;
    if(!checks || typeof checks!=='object' || Array.isArray(checks))return unknown('No acceptance checks configured.');
    const names=Object.keys(checks).filter(name=>checks[name]?.file===file);
    if(!names.length || names.length>10)return unknown('Expected 1 to 10 acceptance checks for this file.');
    if(file==='mtool.manifest.json')return unknown('The change affects the acceptance configuration.');
    const snapshot=await workingCopy(root);
    try {
      const path=resolve(snapshot.root,file);
      if(!path.startsWith(snapshot.root+sep) || await realpath(path)!==path ||
        await readFile(path,'utf8')!==after || await readFile(join(snapshot.root,'mtool.manifest.json'),'utf8')!==manifest)
        return unknown('The changed file or configuration could not be copied exactly.');
      for(const name of names){
        const {run,timeout_s=60}=checks[name];
        const script=typeof run==='string' && /^node ([a-zA-Z0-9_./-]+\.[cm]?js)$/.exec(run)?.[1];
        if(!/^[a-zA-Z0-9_-]{1,80}$/.test(name) || !script || script===file ||
            script.split('/').some(part=>!part || part==='.' || part==='..' || part==='node_modules') ||
            !Number.isInteger(timeout_s) || timeout_s<1 || timeout_s>120)
          return unknown('Invalid acceptance check configuration.');
        const trial=async (original:boolean)=>{
          const copy=await workingCopy(snapshot.root);
          try {
            const target=join(copy.root,file);
            if(original){
              if(before===null)await rm(target);
              else await writeFile(target,before);
            }
            const {stdout}=await execute(process.execPath,['--',script],{
              cwd:copy.root,timeout:timeout_s*1000,maxBuffer:65536,windowsHide:true,
              env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,ProgramFiles:process.env.ProgramFiles,'ProgramFiles(x86)':process.env['ProgramFiles(x86)'],LOCALAPPDATA:process.env.LOCALAPPDATA}
            });
            return stdout.trim();
          } finally {await copy.remove()}
        }
        if(await trial(true)!=='MTOOL_FAIL')return unknown('The acceptance check did not reproduce the original failure.');
        const result=await trial(false);
        if(result==='MTOOL_FAIL')return {status:'failed',checks:[name],message:'The expected behavior still failed.'};
        if(result!=='MTOOL_PASS')return unknown('The acceptance check returned no explicit passing result.');
      }
      if(await readFile(join(root,file),'utf8')!==after || await readFile(join(root,'mtool.manifest.json'),'utf8')!==manifest)
        return unknown('The file or acceptance configuration changed during verification.');
      return {status:'verified',checks:names,message:'Each named check reproduced the failure before the edit and passed afterwards in a copy.'};
    } finally {await snapshot.remove()}
  }catch{return unknown('An acceptance check could not complete. Check the script, dependencies and timeout.')}
}
