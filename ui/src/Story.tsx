import {useId,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {Joint} from './CheckResult';
import {destination,hosted} from './hosted';
import './story.css';

/* Every value here was recorded from a run on Mtool's own samples. tests/story.test.tsx compares
   the roles, tools and cases with contracts/examples, so the story cannot drift from the product. */
export const ROLES='Product Manager:ok,Product Designer:concern,UX Researcher:ok,Technical Writer:ok,Frontend Engineer:concern,Backend Engineer:ok,Full-Stack Engineer:concern,Mobile Engineer:ok,Platform Engineer:ok,Tech Lead:concern,Staff Engineer:concern,Principal Engineer:concern,Engineering Manager:concern,Program Manager:ok,QA Engineer:concern,Test Automation:concern,DevOps Engineer:ok,Release Engineer:ok,Site Reliability:ok,Application Security:ok,Database Admin:ok,Data Engineer:na,Data Analyst:na,Data Scientist:na,ML Engineer:ok,Applied Scientist:ok,Research Scientist:ok,Technical Support:ok,Solutions Engineer:ok,Director of Engineering:concern,VP of Engineering:concern,CTO:concern'
  .split(',').map(entry=>entry.split(':') as [string,'ok'|'concern'|'na']);
export const TOOLS=['Playwright','Vitest','Testing Library','Storybook','axe','Lighthouse','pytest','Bruno','Ajv','Prism','MSW','WireMock','Microcks','Schemathesis','k6','SQLite','DuckDB','PostgreSQL','Flyway','Prisma Studio','React','Sentry','OpenTelemetry','Loki','Jaeger','Promptfoo','Langfuse','Ollama','Netron','MLflow'];
export const ORDERS=[
  {quantity:1,api:'450',saved:'450.00'},
  {quantity:2,api:'900',saved:'950.00'},
  {quantity:3,api:'1350',saved:'1450.00'},
];
export const CASES=[
  {name:'Quantity 2',coupon:'with coupon',expected:'900',shortcut:'900.00',real:'900.00'},
  {name:'Quantity 3',coupon:'with coupon',expected:'1350',shortcut:'1450.00',real:'1350.00'},
  {name:'Quantity 1',coupon:'with coupon',expected:'450',shortcut:'450.00',real:'450.00'},
  {name:'Quantity 1',coupon:'without coupon',expected:'500',shortcut:'500.00',real:'500.00'},
  {name:'Quantity 2',coupon:'without coupon',expected:'1000',shortcut:'900.00',real:'1000.00'},
];
const same=(a:string,b:string)=>Number(a)===Number(b);

const Core=({busy}:{busy?:boolean})=><span className="story-core" data-busy={busy||undefined} aria-hidden="true">
  <i/><i/><img src="/mtool.svg" width="32" height="32" alt=""/></span>;

function Connect(){
  const [added,add]=useState(false);
  return <div className="story-connect" data-added={added||undefined}>
    <div className="story-card story-folder"><small>Your folder</small>
      <strong><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7l2.500 3H21v11H3z"/></svg>my-shop</strong>
      <ul><li>server.js</li><li>routes/orders.js</li><li>db/schema.sql</li></ul>
      {added&&<ul className="story-new" aria-label="Files added">{[1,2,3,4,5].map(n=><li key={n}>new{n}.js</li>)}</ul>}
      <button type="button" onClick={()=>add(!added)}>{added?'Start over':'Try it: add 5 files'}</button>
    </div>
    <span className="story-cable" aria-hidden="true"/><Core busy={added}/><span className="story-cable" aria-hidden="true"/>
    <ol className="story-feed" aria-live="polite">
      <li className="story-card"><small>First check of your folder</small>0 problems, 5 warnings</li>
      {added&&<><li className="story-card"><small>You added 5 files</small>Mtool checked again by itself</li>
        <li className="story-card" data-tone="bad"><small>1 new problem</small>A value is written into the text of a query</li></>}
    </ol>
  </div>;
}

function Website(){
  return <div className="story-site">
    <div className="story-card story-browser" aria-hidden="true">
      <div className="story-tabbar"><i/><i/><i/><span>Notebook shop</span></div>
      <div className="story-page"><b>Notebook, 500.00 each</b><span>1</span><span>SAVE10</span><em>Place order</em></div><div className="story-beam"/>
    </div>
    <ul className="story-feed">
      <li className="story-card" data-tone="bad"><small>Problem</small>Not set up for phones</li>
      <li className="story-card" data-tone="warn"><small>Warning</small>No browser tab icon</li>
      <li className="story-card"><small>Note</small>No page description</li>
    </ul>
  </div>;
}

const HOLES=[['GET /users','A visitor can change the database command'],['GET /hello','A link can run foreign code on the page'],['GET /file','A visitor can read files of the server'],['GET /price','The service crashes when quantity is zero']];
const Security=()=><ul className="story-holes">{HOLES.map(([route,what])=>
  <li key={route}><code>{route}</code><span>{what}</span><small>Seen while running</small></li>)}</ul>;

const STATUS={ok:'clear',concern:'concern',na:'not applicable'};
function Review(){
  const count=(status:string)=>ROLES.filter(role=>role[1]===status).length;
  return <div className="story-review">
    <p><b data-tone="ok">{count('ok')} clear</b><b data-tone="warn">{count('concern')} concerns</b><b>{count('na')} not applicable</b></p>
    <ul>{ROLES.map(([name,status],i)=><li key={name} data-status={status} style={{'--i':i%8+Math.floor(i/8)} as React.CSSProperties}>
      {name}<span className="sr-only">, {STATUS[status]}</span></li>)}</ul>
  </div>;
}

function Trace(){
  const [quantity,set]=useState(2);
  const order=ORDERS[quantity-1],held=same(order.api,order.saved);
  return <div className="story-trace" data-held={held||undefined}>
    <div className="story-stepper" role="group" aria-label="Quantity ordered">Quantity
      <button type="button" aria-label="Fewer" disabled={quantity===1} onClick={()=>set(quantity-1)}>−</button>
      <output>{quantity}</output>
      <button type="button" aria-label="More" disabled={quantity===3} onClick={()=>set(quantity+1)}>+</button>
      <span>Coupon SAVE10</span></div>
    <div className="story-stages" key={quantity}>
      <div className="story-card"><small>API confirmed</small><b>{order.api}</b></div>
      <Joint outcome={held?'held':'violated'} left={order.api} right={order.saved}/>
      <div className="story-card" data-tone={held?undefined:'bad'}><small>Database saved</small><b>{order.saved}</b></div>
    </div>
    <p className="story-verdict" aria-live="polite">{held?'Rule held. Both stages agree.':<>Rule broken, first seen at Database. <code>save-order.js:3</code></>}</p>
  </div>;
}

function Fix(){
  const [real,choose]=useState(false);
  const broken=CASES.filter(item=>!same(item.expected,real?item.real:item.shortcut)).length;
  return <div className="story-fix">
    <div className="story-choice" role="group" aria-label="Choose a fix">
      <button type="button" aria-pressed={!real} onClick={()=>choose(false)}>Hard-code 900</button>
      <button type="button" aria-pressed={real} onClick={()=>choose(true)}>Correct the formula</button></div>
    <pre className="story-diff"><del>- price * quantity - price * percent / 100</del>{'\n'}
      <ins>{real?'+ price * quantity * (100 - percent) / 100':'+ quantity = 2 ? 900 : price * quantity - price * percent / 100'}</ins></pre>
    <ul className="story-cases" key={String(real)}>{CASES.map((item,i)=>{
      const saved=real?item.real:item.shortcut,ok=same(item.expected,saved);
      return <li key={i} data-tone={ok?undefined:'bad'}><strong>{item.name}</strong><small>{item.coupon}</small>
        <code>{item.expected} <span aria-hidden="true">{ok?'=':'≠'}</span><span className="sr-only">{ok?'equals':'does not equal'}</span> {saved}</code></li>})}</ul>
    <p className="story-verdict" data-tone={broken?'bad':'ok'} aria-live="polite"><b key={String(real)}>{broken?'Caught.':'Verified.'}</b>{' '}
      {broken?`The shortcut breaks ${broken} other orders.`:'5 of 5 pass. Remove the fix and the bug comes back.'}</p>
  </div>;
}

const Recipes=()=><ul className="story-recipes">
  {[['Fixed build','Passed',[1,1,1,1,1]],['Buggy build','Caught again',[0,0,1,1,1]]].map(([build,verdict,marks])=>
    <li className="story-card" key={build as string} data-tone={verdict==='Passed'?'ok':'bad'}>
      <div><small>Coupon total · {build}</small><span aria-hidden="true">{(marks as number[]).map((ok,i)=><i key={i} data-ok={ok||undefined}>{ok?'✓':'✕'}</i>)}</span></div>
      <strong>{verdict}</strong></li>)}</ul>;

const Toolbox=()=><ul className="story-tools">{TOOLS.map((name,i)=><li key={name} style={{'--i':i} as React.CSSProperties}>{name}</li>)}</ul>;

type Task={id:string;name:string;icon:string;title:string;steps:string[];start:[string,string];result:string;source:string;web?:string[];dark?:boolean;view:()=>ReactNode};
/* The steps use the words on the buttons of the screens they lead to. */
const tasks:Task[]=[
  {id:'connect',name:'Keep my project checked',icon:'M9 15l6-6M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3',title:'Keep my project checked',steps:['Open Projects and paste the path of your project folder.','Select Check folder. Mtool reads the files and does not run your code.','Leave Mtool running. It checks again by itself after a big change.'],start:['Choose my folder','?projects'],result:'Each check lists the problems it found, with the file and line.',source:'a sample shop',view:Connect},
  {id:'website',name:'Check my website',icon:'M3 5h18v14H3zM3 9h18',title:'Check my website',steps:['Open Projects and paste the address of your site.','Confirm that you may test it, then select Check website.','Read what to fix: broken links, errors, access and phone problems.'],web:['Open Website check and paste the address of your site.','Confirm that you may test it, then start the scan.','Read what to fix on each page.'],start:['Check a website',hosted?'?site':'?projects'],result:'Mtool opens the page and sorts what it finds by importance.',source:'the demo shop page',view:Website},
  {id:'security',name:'Find security holes',icon:'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',title:'Find security holes',steps:['Open Projects and check your project folder.','On its card, select Run tests too, then Allow and check now.','Open the full report. Each security problem shows how it was proved.'],start:['Check my project','?projects'],result:'Mtool attacks a copy of the service and reports only what worked.',source:'a deliberately unsafe test service',dark:true,view:Security},
  {id:'review',name:'Review my code',icon:'M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14',title:'Review my code',steps:['Open Projects and paste a folder path or a GitHub link.','Select the check button and wait for the report.','Start with the first problem. The report shows the file, the line and a suggested change.'],web:['Open Projects and choose files, or paste a public GitHub link.','Start the check and wait for the report.','Start with the first problem in the list.'],start:['Review a project','?projects'],result:'A review reads the same evidence from 32 roles and says which have a concern.',source:'Mtool reviewing itself',view:Review},
  {id:'trace',name:'Find where data goes wrong',icon:'M3 12h4l3-8 4 16 3-8h4',title:'Find where data goes wrong',steps:['Open Local trace and set up your project once.','Choose a build and select Run check.','See the first stage where the value changes: browser, API or database.'],start:['Trace a failure','?trace'],result:'Change the quantity below. With 2 or more, the database saves a different total.',source:'the demo shop',view:Trace},
  {id:'fix',name:'Test a fix before I use it',icon:'M4 12l5 5L20 6',title:'Test a fix before I use it',steps:['Open a failed trace and select Find the cause.','Propose a change. Mtool tests it in a copy of your project.','Read the plan. Your files change only after you select Approve and fix.'],start:['Open investigations','?investigation'],result:'Choose a fix below. A shortcut works for one order and breaks others.',source:'the demo shop, code shortened',dark:true,view:Fix},
  {id:'recipes',name:'Stop a bug from coming back',icon:'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',title:'Stop a bug from coming back',steps:['Open a verified investigation, name it and select Save as recipe.','Open Recipes and choose the build to test.','Select Run recipe. It repeats every saved case without AI.'],start:['Open my recipes','?recipes'],result:'The same five cases pass on the fixed build and catch the bug on the old one.',source:'the demo shop',view:Recipes},
  {id:'toolbox',name:'Run one tool',icon:'M3 8h18v12H3zM8 8V4h8v4M3 13h18',title:'Run one tool',steps:['Open the toolbox and choose a tool.','Check its status. Some tools need an install or an account first.','Run it and read the result on the same page.'],web:['Open the toolbox.','Paste your JSON.','Read the result on the same page.'],start:['Open the toolbox','?tools'],result:'30 tools that developers already use, in one list.',source:'the Mtool toolbox',dark:true,view:Toolbox},
];

/** Answers "what can I do here, and how?". The visitor chooses a task; nothing moves by itself. */
export function Story(){
  const base=useId();
  const [active,choose]=useState(0);
  const tabs=useRef<(HTMLButtonElement|null)[]>([]);
  function keys(event:KeyboardEvent){
    const next={ArrowDown:active+1,ArrowRight:active+1,ArrowUp:active-1,ArrowLeft:active-1,Home:0,End:tasks.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    const index=(next+tasks.length)%tasks.length;
    choose(index);tabs.current[index]?.focus();
  }
  const task=tasks[active],View=task.view,desktop=hosted&&!task.web,steps=hosted&&task.web||task.steps;
  return <section className="story" aria-labelledby={base+'title'}>
    <div className="story-head"><h2 id={base+'title'}>What do you want to do?</h2><p>Choose a task. You get the steps, a button to start, and an example of the result.</p></div>
    <div className="story-layout">
      <div className="story-tabs" role="tablist" aria-label="Tasks" aria-orientation="vertical" onKeyDown={keys}>
        {tasks.map((item,i)=><button type="button" role="tab" key={item.id} id={base+item.id} ref={node=>{tabs.current[i]=node}}
          aria-selected={i===active} aria-controls={base+'panel'} tabIndex={i===active?0:-1} onClick={()=>choose(i)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.icon}/></svg>{item.name}</button>)}
      </div>
      <div className="story-panel" role="tabpanel" id={base+'panel'} aria-labelledby={base+task.id}>
        <div className="story-guide" key={task.id+'guide'}>
          <h3>{task.title}</h3>
          <ol className="story-steps">{steps.map(step=><li key={step}>{step}</li>)}</ol>
          <a className="story-start" href={destination(desktop?'?projects':task.start[1])}>{desktop?'See what works in the browser':task.start[0]} <span aria-hidden="true">→</span></a>
          {desktop&&<p className="story-desktop">This task needs Mtool on your computer. Run <code>npm start</code> in the Mtool folder.</p>}
        </div>
        <figure className="story-stage" data-dark={task.dark||undefined}>
          <figcaption><b>Example</b> {task.result}</figcaption>
          <div className="story-view" key={task.id}><View/></div>
          <small>Recorded with {task.source}. This is not your project.</small>
        </figure>
      </div>
    </div>
  </section>;
}
