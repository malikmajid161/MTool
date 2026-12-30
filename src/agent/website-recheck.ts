import { dirname, join, resolve } from "node:path";
import { RequestError } from "../errors.ts";
import { readSource, type SourceFile } from "../health/source.ts";
import { newSiteCheck, runSiteCheck } from "../site/check.ts";
import { parseSiteRequest } from "../site/request.ts";
import { pythonFor, serveFolder, startService, workingCopy } from "./run-parts.ts";
import { understand, type Understanding } from "./understand.ts";
import type { SiteCheck, SiteEvent } from "../../contracts/site.ts";
import type { Examination } from "../../contracts/examination.ts";
import type { Store } from "../store.ts";

// Resolve only an explicit directory for a service that also serves the home page.
export function siteOwner(root: string, site: string, u: Understanding, files: SourceFile[]) {
  const owners = u.services.filter(s => {
    const entry = join(s.folder, s.app.split(":")[0]!.replaceAll(".", "/") + ".py");
    const source = files.find(f => resolve(root, f.file) === entry)?.text ?? "";
    if (!/@\w+\.(?:route|get)\(\s*["']\/["']/.test(source)) return false;
    if (s.kind === "Flask") {
      const dir = /\bFlask\s*\([^)]*?\bstatic_folder\s*=\s*["']([^"']+)["']/.exec(source)?.[1];
      return !!dir && resolve(dirname(entry), dir) === site;
    }
    if (s.kind !== "FastAPI") return false;
    for (const m of source.matchAll(/^\s*\w+\.mount\(\s*["'][^"']+["']\s*,\s*StaticFiles\(\s*directory\s*=\s*(?:str\(\s*)?(?:["']([^"']+)["']|(\w+))\s*[,)]/gm)) {
      if (m[1] && resolve(s.folder, m[1]) === site) return true;
      for (const v of source.matchAll(/^(\w+)\s*=\s*Path\(__file__\)(?:\.resolve\(\))?\.(parent|parents\[(\d)\])\s*\/\s*["']([^"']+)["']/gm)) {
        if (m[2] === v[1] && resolve(dirname(entry), "../".repeat(Number(v[3] ?? 0)), v[4]!) === site) return true;
      }
    }
    return false;
  });
  return owners.length === 1 ? owners[0] : undefined;
}

export async function recheckWebsite(e: Examination, pid: string, id: string, sites: Store<SiteCheck>,
  output: string, send: (event: SiteEvent)=>void, started: ()=>void) {
  const problem = e.problems.find(p=>p.id===pid);
  if (!e.runs || e.status!=="finished" || problem?.area!=="interface" || problem.proof!=="ran" ||
      problem.title!=="A file or request on the page fails" || !problem.step?.startsWith("site:") ||
      !e.steps.some(step=>step.id===problem.step && step.status==="done"))
    throw new RequestError(400,"invalid_website","Choose a browser request from a completed project run.");
  // An old port can now belong to a different service. Never send a request to the saved URL.
  const path = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+(\/[^?#\s]*?)(?=[: ]\s|[?#]|$)/.exec(problem.evidence[0] ?? "")?.[1];
  const copy = await workingCopy(e.folder);
  try {
    const u = await understand(copy.root);
    const site = u.sites.find(s=>"site:"+s.name===problem.step);
    if (!site) throw new RequestError(400,"missing_website","This page moved. Check the project again to locate it.");
    const owner = siteOwner(copy.root, site.folder, u, await readSource(copy.root));
    if (owner?.fixed) throw new RequestError(400,"unsafe","The app uses a fixed database. Start it with a test database and check its address instead.");
    if (!owner && (u.services.length || u.nodeServices.length))
      throw new RequestError(400,"unknown_server","Mtool could not match this page to one app server. Use the running app’s address instead.");
    const python = owner && await pythonFor(owner, [], false);
    if (python && "blocked" in python) throw new RequestError(400,"missing_packages","The project needs Python packages. Set up its environment and retry.");
    const app = await (owner && python ? startService(owner, owner.folder,python.python) : serveFolder(site.folder))
      .catch(()=>{throw new RequestError(400,"start_failed","The website did not start. Check the app’s local setup and retry.");});
    try {
      const request = parseSiteRequest({url:app.url,allowed:true,max_pages:1,flows:[]});
      const check = newSiteCheck(request);
      check.site_check_id = id;
      check.recheck = {examination_id:e.examination_id,problem_id:pid,project:e.project,server:owner?.kind ?? "Static files",path:path ?? null,status:null};
      sites.hold(id,check);
      started();
      await runSiteCheck(check,request,output,send);
    } finally { await app.stop(); }
  } finally { sites.release(id); await copy.remove(); }
}
