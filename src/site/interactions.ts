import type { Browser } from "playwright-core";
import { join } from "node:path";
import type { Interaction, SitePage } from "../../contracts/site.ts";
import type { Findings } from "./findings.ts";
import { redact } from "../agent/redact.ts";

export async function inspectControls(browser: Browser, page: SitePage, folder: string,
  image: (name:string)=>string, say:(step:string,shot?:string)=>void, findings:Findings) {
  const rows: Interaction[] = [];
  const log = (row:Interaction) => {
    rows.push(row);
    say(redact(page.url) + " · " + row.label + " · " + row.detail, row.shot);
  };
  const ctx = await browser.newContext({ serviceWorkers:"block", acceptDownloads:false });
  try {
    let sealed = false, blocked = 0;
    await ctx.routeWebSocket("**/*", socket => socket.close());
    await ctx.route("**/*", r => {
      if (sealed || !["GET","HEAD"].includes(r.request().method())) {
        blocked++;
        return r.abort();
      }
      return r.continue();
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(1200);
    await p.goto(page.url,{timeout:10000,waitUntil:"load"});
    if (p.url().split("#")[0] !== page.url.split("#")[0]) throw Error("redirect");
    sealed = true;
    await ctx.setOffline(true);
    await p.evaluate(() => document.addEventListener("submit",e=>e.preventDefault(),true));
    const fields = await p.evaluate(() => {
      const result = Array.from(document.forms,(f,i)=>({
        label:"Form " + (i+1), detail:f.elements.length+" controls"+(f.noValidate?" · native submission checks disabled":""), tested:true
      }));
      for (const el of Array.from(document.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input:not([type=hidden],[type=submit],[type=button],[type=reset],[type=image]),select,textarea')).slice(0,200)) {
        const label = (el.form ? "Form "+(Array.from(document.forms).indexOf(el.form)+1)+" / " : "") +
          (el.labels?.[0]?.textContent?.trim() || el.name || el.id || el.type).slice(0,80);
        const clone = el.cloneNode(true) as typeof el;
        const checks:string[] = [];
        if (el.willValidate) {
          if (clone instanceof HTMLInputElement) clone.checked=false;
          clone.value="";
          if (el.required) checks.push(clone.validity.valueMissing?"empty rejected (valueMissing)":"empty allowed by browser");
          if (["email","url"].includes(el.type)) {
            clone.value="invalid";
            checks.push(clone.validity.typeMismatch?"invalid format rejected (typeMismatch)":"format accepted");
          }
          if (clone instanceof HTMLInputElement && clone.type==="number") {
            if (clone.min) { clone.value=String(Number(clone.min)-1); if(clone.validity.rangeUnderflow) checks.push("below minimum rejected"); }
            if (clone.max) { clone.value=String(Number(clone.max)+1); if(clone.validity.rangeOverflow) checks.push("above maximum rejected"); }
          }
          if (clone instanceof HTMLInputElement && clone.pattern && clone.type!=="file") {
            clone.value="!";
            checks.push(clone.validity.patternMismatch?"pattern rejected !":"pattern test inconclusive");
          }
        }
        result.push({label,detail:checks.join(" · ") || "No supported native test",tested:!!checks.length});
      }
      return result;
    });
    for (const field of fields) log({label:redact(field.label),detail:field.detail,state:field.tested?"observed":"skipped"});
    const buttons = await p.$$("button,[role=button],[role=tab],input[type=submit],input[type=button],input[type=reset],input[type=image]");
    // Exercise dialog triggers last so a modal does not cover other targets.
    const triggers = new Set(await Promise.all(buttons.slice(0,200).map(async b =>
      await b.evaluate(el => el.matches('[aria-haspopup=dialog]') || /assistant/i.test(el.getAttribute("aria-label") || "")) ? b : null)));
    buttons.sort((a,b)=>Number(triggers.has(a))-Number(triggers.has(b)));
    const until = Date.now()+12000;
    let clicks=0, shots=0;
    for (const [i,button] of buttons.slice(0,200).entries()) {
      const info = await button.evaluate(el=>{
        const label = (el.getAttribute("aria-label") || el.textContent?.trim() || el.getAttribute("title") || "").slice(0,90);
        const safe = !el.matches(":disabled,[aria-disabled=true],input:not([type=button]),a,[download]") &&
          !(el instanceof HTMLButtonElement && el.form && el.type!=="button") &&
          !/delete|remove|pay|save|install|submit|logout|sign out|reset|purchase|send|start|run|confirm|apply|cancel/i.test(label) &&
          (el.matches('[role=tab],[aria-expanded]') || /^(open )?(menu|navigation|help|details|browser|api|database|github|project setup|local traces|website checks|pause companion animation|[0-9]+ pages?|add flow|close assistant|mtool assistant|next|previous|back|close|filters|faq|settings|more|show more|light|dark|system)$/i.test(label));
        return {label,safe};
      });
      const label=redact(info.label || "Button "+(i+1));
      const skip=(detail:string)=>log({label,detail,state:"skipped"});
      if (!info.safe) {skip("Requires an explicit flow");continue;}
      if (clicks>=40 || Date.now()>until) {skip("Page interaction limit");continue;}
      if (!await button.evaluate(el=>el.isConnected) || !await button.isVisible()) {skip("Hidden or replaced");continue;}
      say(redact(page.url)+" · Clicking "+label);
      const requestsBefore = blocked;
      const errors:string[]=[];
      const incomplete=()=>blocked > requestsBefore || errors.some(message=>/failed to fetch|networkerror|loading chunk|load failed/i.test(message));
      let outcome="no visible change observed";
      const observe = () => button.evaluate(el=>({
        expanded:el.getAttribute("aria-expanded"),
        selected:el.getAttribute("aria-selected"),
        text:document.body.innerText.slice(0,20000)
      }));
      const before=await observe();
      const capture=(e:Error)=>{errors.push(redact(e.message.slice(0,240)))};
      p.on("pageerror",capture);
      let shot:string|undefined;
      try {
        await button.scrollIntoViewIfNeeded();
        const box=await button.boundingBox();
        if (!box) {skip("No visible target");continue;}
        clicks++;
        await button.click({timeout:800});
        await p.waitForTimeout(160);
        const after=await observe();
        if (after.expanded!==before.expanded && after.expanded!==null) outcome=after.expanded==="true"?"expanded":"collapsed";
        else if (after.selected!==before.selected && after.selected!==null) outcome=after.selected==="true"?"selected":"deselected";
        else if (before.text!==after.text) outcome="visible text changed";
        if (incomplete()) {
          skip("Clicked · offline check incomplete (network required)");
          continue;
        }
        if (errors.length && shots<6) {
          const name=page.page_id+"-action"+(++shots);
          const rect=await button.boundingBox().catch(()=>null) ?? box;
          const marker=await p.evaluateHandle(r=>{
            const mark=document.createElement("div");
            mark.style.cssText="position:fixed;pointer-events:none;z-index:2147483647;border:3px solid #dc2626;border-radius:6px;box-shadow:0 0 0 2px white;left:"+(r.x-3)+"px;top:"+(r.y-3)+"px;width:"+r.width+"px;height:"+r.height+"px;box-sizing:content-box";
            document.documentElement.append(mark);
            return mark;
          },rect);
          try {await p.screenshot({path:join(folder,name+".png")});shot=image(name);}
          finally {await marker.evaluate(m=>m.remove());}
        }
      } catch {
        if (incomplete()) {skip("Offline check incomplete (network required)");continue;}
        if (!errors.length) {skip("Could not complete click in isolation");continue;}
      } finally {p.off("pageerror",capture);}
      const detail=errors.length?"Script error after click · "+errors[0]:"Clicked offline · "+outcome;
      log({label,detail,shot,state:errors.length?"problem":"observed"});
      if (errors.length) findings.add({key:page.page_id+"-"+i,category:"page_error",severity:"problem",title:"Script error after clicking "+label,
        impact:"This control may stop responding.",fix:"Repeat this click online and inspect the exception. Offline requests were blocked.",page_id:page.page_id,evidence:[detail]});
    }
    if(buttons.length>200 || (page.controls?.fields??0)>200) log({label:"Coverage",detail:"Limited to 200 buttons and 200 fields",state:"skipped"});
  } catch {log({label:"Control checks",detail:"Could not finish the isolated check",state:"skipped"});}
  finally {await ctx.close();}
  return rows;
}
