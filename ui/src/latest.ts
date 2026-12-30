import type {Check} from '../../contracts/evidence';
import type {CheckListItem} from '../../contracts/evidence';
import type {Examination,ExaminationListItem} from '../../contracts/examination';
import type {Investigation,InvestigationListItem,Recipe} from '../../contracts/investigation';
import type {SiteCheckListItem} from '../../contracts/site';
import type {ToolInfo} from '../../contracts/toolbox';
import type {ConnectedFolder} from '../../contracts/workspace';
import {request} from './api';
import {hasBundledShop} from './bundled';

/** The newest saved result for a task. Every value comes from the server, and null means that there is none yet. */
export interface Latest {
  title:string;when?:string;text:string;
  facts?:[string,number][];lines?:{text:string;place?:string;tone?:'bad'}[];
  values?:{left:string|number|boolean|null;right:string|number|boolean|null;leftName:string;rightName:string};
  open:[string,string];
}
type Get=<T>(path:string)=>Promise<T>;
const safe=(id:unknown):id is string=>typeof id==='string'&&/^[\w-]+$/.test(id);
const word=(s:string)=>s.toLowerCase().replaceAll('_',' ');
async function rows<T extends {started_at?:string}>(get:Get,path:string):Promise<T[]> {
  const list=await get<T[]>(path);if(!Array.isArray(list))throw Error('Unexpected answer');
  return [...list].sort((a,b)=>Date.parse(b.started_at??'')-Date.parse(a.started_at??''));
}
async function report(get:Get) {
  const item=(await rows<ExaminationListItem>(get,'/api/examinations')).find(e=>e.status==='finished'&&safe(e.examination_id));
  return item?await get<Examination>('/api/examinations/'+item.examination_id):null;
}
const count=(e:Examination,severity:string)=>e.problems.filter(p=>p.severity===severity).length;
const line=(p:Examination['problems'][number])=>({text:p.title,...(p.place&&{place:p.place.file+':'+p.place.line}),...(p.severity==='problem'&&{tone:'bad' as const})});

const sources:Record<string,(get:Get)=>Promise<Latest|null>>={
  async connect(get) {
    const {folders}=await get<{folders:ConnectedFolder[]}>('/api/workspace');
    const f=folders.find(x=>safe(x.examination_id))??folders[0];
    if(!f)return null;
    return {title:f.project,text:f.summary||f.reason,lines:[{text:{watching:'Mtool is watching this folder now',running:'A check is running now',queued:'The next check waits for its turn',error:'This folder needs attention'}[f.status],place:f.folder}],
      open:safe(f.examination_id)?['Open the report','?examination='+f.examination_id]:['Open Projects','?projects']};
  },
  async website(get) {
    const s=(await rows<SiteCheckListItem>(get,'/api/site-checks')).find(x=>safe(x.site_check_id));
    return s?{title:s.url,when:s.started_at,text:s.summary,facts:[['Pages',s.counts.pages],['Problems',s.counts.problems],['Warnings',s.counts.warnings]],open:['Open the report','?site='+s.site_check_id]}:null;
  },
  async security(get) {
    const e=await report(get);if(!e)return null;
    const found=e.problems.filter(p=>p.verification?.verdict!=='false-alarm'&&(p.area==='security'||/injection/i.test(p.why))),missed=e.steps.filter(s=>s.status==='skipped'||s.status==='blocked');
    return {title:e.project,when:e.started_at,text:found.length?`${found.length} security ${found.length===1?'finding':'findings'} in the last check.`:'The last check found no security problem in what it looked at.',
      lines:[...found.slice(0,4).map(line),...missed.slice(0,2).map(s=>({text:'Not run: '+s.name}))],open:['Open the report','?examination='+e.examination_id]};
  },
  async review(get) {
    const e=await report(get);if(!e)return null;
    return {title:e.project,when:e.started_at,text:e.summary,facts:[['Problems',count(e,'problem')],['Warnings',count(e,'warning')],['Notes',count(e,'note')],...(e.sourceReceipt?[['Files read',e.sourceReceipt.read.length] as [string,number]]:[])],lines:e.problems.slice(0,3).map(line),open:['Open the report','?examination='+e.examination_id]};
  },
  async trace(get) {
    const c=(await rows<CheckListItem>(get,'/api/checks')).find(x=>x.status==='finished'&&safe(x.check_id));if(!c)return null;
    const v=(await get<Check>('/api/checks/'+c.check_id)).violation;
    return {title:c.build,when:c.started_at,text:c.summary,...(v&&{values:{left:v.left,right:v.right,leftName:v.left_label,rightName:v.right_label}}),open:['Open the trace','?check='+c.check_id]};
  },
  async fix(get) {
    const i=(await rows<InvestigationListItem>(get,'/api/investigations')).find(x=>safe(x.investigation_id));if(!i)return null;
    const full=await get<Investigation>('/api/investigations/'+i.investigation_id);
    return {title:i.build,when:i.started_at,text:i.summary,lines:full.proposals.map(p=>({text:`${p.id} ${word(p.applied?.status??p.status)}: ${p.explanation}`,place:p.file,...(p.status==='failed'&&{tone:'bad' as const})})),open:['Open the investigation','?investigation='+i.investigation_id]};
  },
  async recipes(get) {
    const list=await get<Recipe[]>('/api/recipes');if(!list.length)return null;
    return {title:`${list.length} saved ${list.length===1?'recipe':'recipes'}`,text:'Choose a build in Recipes to run them again.',lines:list.slice(0,4).map(r=>({text:`${r.name}: ${r.cases.length} cases, ${r.status==='draft'?'seen failing only':word(r.status)}`})),open:['Open Recipes','?recipes']};
  },
  async toolbox(get) {
    const list=await get<ToolInfo[]>('/api/toolbox');if(!list.length)return null;
    const ready=list.filter(t=>t.state==='ready');
    return {title:'Tools on this computer',text:ready.length?`Ready to run: ${ready.slice(0,8).map(t=>t.name).join(', ')}${ready.length>8?` and ${ready.length-8} more`:''}.`:'No tool is ready to run yet.',facts:[['Ready',ready.length],['Need setup',list.length-ready.length]],open:['Open the toolbox','?tools']};
  },
};
const DEMO=new Set(['trace','fix','recipes']);
/** The bundled demo shop has results of its own. They are not the visitor's work, so they do not count. */
export async function latest(task:string,signal?:AbortSignal):Promise<Latest|null> {
  const get:Get=path=>request(path,{signal,cache:'no-store'});
  if(DEMO.has(task)&&await hasBundledShop(signal))return null;
  return sources[task](get);
}
