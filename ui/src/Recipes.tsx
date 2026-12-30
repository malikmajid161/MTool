import { HistoryControls, useHiddenHistory } from './HistoryControls';
import {SourceRecipes} from './SourceRecipes';
import {useEffect, useState} from 'react';
import type {Project} from '../../contracts/evidence';
import type {Recipe, RecipeRun} from '../../contracts/investigation';
import {request, post} from './api';
import {Header} from './Header';
import {bundledShop} from './bundled';
import './recipes.css';

export function Recipes() {
  const [recipes,setRecipes]=useState<Recipe[]>([]);
  const [project,setProject]=useState<Project>();
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  const [running,setRunning]=useState(false);
  useEffect(()=>{
    const stop=new AbortController();
    setLoading(true);setError('');setProject(undefined);setRecipes([]);
    Promise.all([request<Recipe[]>('/api/recipes',{signal:stop.signal}),request<Project>('/api/project',{signal:stop.signal})]).then(([items,active])=>{
      if(stop.signal.aborted)return;
      if(!Array.isArray(items)||!Array.isArray(active.builds))throw new Error('Cannot read the recipe library. Check the backend and retry.');
      setRecipes(items);setProject(active);
    }).catch(e=>{if(!stop.signal.aborted)setError(e instanceof Error?e.message:'Could not load recipes.');}).finally(()=>{if(!stop.signal.aborted)setLoading(false)});
    return ()=>stop.abort();
  },[revision]);
  return <div className="workbench trace desk"><a className="skip-link" href="#main">Skip to recipes</a><Header/><main id="main" className="recipes">
    <div className="section-heading"><div><p className="eyebrow">Repeatable checks</p><h1>Recipes</h1></div><button disabled={loading||running} onClick={()=>setRevision(n=>n+1)}>Refresh recipes</button></div>
    <SourceRecipes revision={revision} locked={running} onRunning={setRunning}/>
    {loading&&<p role="status">Loading recipes…</p>}
    {error&&<p role="alert">{error}</p>}
    {!loading&&!error&&project&&!bundledShop(project)&&<>
      <h2>Build recipes · {project.name}</h2>
      <p>Replay saved cases against a build. Running a build starts project code and checks its configured rules.</p>
      {!recipes.length&&<p>No saved recipes yet.</p>}
      <p>Save a recipe from a <a href="?investigation">verified investigation</a> to keep its cases and proof.</p>
      {recipes.map(recipe=><RecipeDetails key={`${revision}-${recipe.recipe_id}`} recipe={recipe} project={project} locked={running} onRunning={setRunning}/>)}
    </>}
  </main></div>;
}

type BuildSummary = Pick<RecipeRun,'build'|'status'|'started_at'>;
function summaries(key:string):BuildSummary[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    if(Array.isArray(list))return list.filter(r=>r && typeof r.build==='string' &&
      ['passed','failed','inconclusive','error'].includes(r.status) && typeof r.started_at==='string' && Number.isFinite(Date.parse(r.started_at)));
  } catch { /* No saved runs in this browser. */ }
  return [];
}

function RecipeDetails({recipe,project,locked,onRunning}:{recipe:Recipe;project?:Project;locked:boolean;onRunning:(running:boolean)=>void}) {
  const key = 'mtool:build-runs:'+JSON.stringify([project?.project_id,recipe.recipe_id,recipe.investigation_id]);
  const hidden = useHiddenHistory();
  const [runs,saveRuns] = useState(()=>summaries(key));
  const runId = (run:BuildSummary)=>key+':'+run.started_at;
  const [build,setBuild]=useState('');
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<RecipeRun>();
  const [error,setError]=useState('');
  async function run() {
    if(locked||busy||!project?.builds.some(item=>item.id===build))return;
    setBusy(true);onRunning(true);setError('');setResult(undefined);
    try {
      const run = await post<RecipeRun>('/api/recipes/'+encodeURIComponent(recipe.recipe_id)+'/runs',{build});
      if (run.recipe_id!==recipe.recipe_id || run.build!==build || !Array.isArray(run.cases) ||
          !['passed','failed','inconclusive','error'].includes(run.status) || !Number.isFinite(Date.parse(run.started_at)))
        throw Error('Could not read the recipe result.');
      setResult(run);
      const updated = [{build,status:run.status,started_at:run.started_at},...summaries(key)];
      saveRuns(updated);
      try {localStorage.setItem(key,JSON.stringify(updated));}
      catch {setError('Run complete. Browser storage is unavailable, so this result will not persist.');}
    }
    catch(e){setError(e instanceof Error?e.message:'Recipe run failed.');}
    finally{setBusy(false);onRunning(false);}
  }
  const shown=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value);
  const pairs=(value:object)=>Object.entries(value??{}).map(([key,item])=><span key={key}><small>{key}</small> <code>{item===null?'none':shown(item)}</code></span>);
  return <section className="recipe" aria-label={recipe.name}>
    <div className="recipe-head">
      <div><h2>{recipe.name}</h2><span className="recipe-state" data-state={recipe.status}>{recipe.status==='draft'?'Seen failing only':recipe.status}</span>
      <p>{recipe.rule_statement}</p></div>
      <form onSubmit={event=>{event.preventDefault();void run()}}><label>Build<select value={build} disabled={locked} onChange={event=>setBuild(event.target.value)}><option value="">Choose a build</option>{project?.builds.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label><button className="primary" disabled={locked||!project?.builds.some(item=>item.id===build)}>{busy?'Running recipe…':'Run recipe'}</button></form>
    </div>
    {busy&&<p role="status">Running saved cases. This may take several minutes. Keep this page open for the result.</p>}
    {error&&<p role="alert">{error}</p>}
    {result&&<section className="recipe-result" data-state={result.status} aria-label="Recipe run result" aria-live="polite"><h3>Run result · {result.status}</h3><p>Build · {result.build}</p><p>{result.message}</p><ul>{result.cases.map((item,index)=><li key={index} data-outcome={item.outcome}><strong>{item.label}</strong> · {item.outcome}<p>{item.message}</p><details><summary>Captured case evidence</summary><pre>{JSON.stringify({inputs:item.inputs,results:item.results},null,2)}</pre></details></li>)}</ul></section>}
    <div className="recipe-table" role="region" aria-label={'Saved cases of '+recipe.name} tabIndex={0}><table>
      <thead><tr><th scope="col">Saved case</th><th scope="col">Role</th><th scope="col">Inputs</th><th scope="col">Expected</th></tr></thead>
      <tbody>{recipe.cases.map((item,index)=><tr key={index} data-role={item.role}><th scope="row">{item.label}</th><td>{item.role}</td><td>{pairs(item.inputs)}</td><td>{pairs(item.expected)}</td></tr>)}</tbody>
    </table></div>
    <div className="recipe-foot">
      {recipe.proof&&<dl className="recipe-proof"><div><dt>Failed on</dt><dd>{recipe.proof.failed_on}</dd></div><div><dt>Passed on</dt><dd>{recipe.proof.passed_on}</dd></div></dl>}
      <a href={`?investigation=${encodeURIComponent(recipe.investigation_id)}`}>Open source investigation</a>
    </div>
    {!!runs.length && <section aria-label="Build run history">
      <h3>Build run history</h3>
      <HistoryControls ids={runs.map(runId)} label="build run"/>
      {runs.filter(r=>!hidden.has(runId(r))).map(r=><p key={runId(r)}>
        <strong>{r.build} · {r.status}</strong> · {new Date(r.started_at).toLocaleString()}
      </p>)}
    </section>}
  </section>;
}
