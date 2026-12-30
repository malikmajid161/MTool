import {useEffect,useId,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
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
    <div className="story-card story-folder">
      <strong><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7l2.500 3H21v11H3z"/></svg>my-shop</strong>
      <ul><li>server.js</li><li>routes/orders.js</li><li>db/schema.sql</li></ul>
      {added?<ul className="story-new" aria-label="Files added">{[1,2,3,4,5].map(n=><li key={n}>new{n}.js</li>)}</ul>
        :<button type="button" onClick={()=>add(true)}>Add 5 files</button>}
    </div>
    <span className="story-cable" aria-hidden="true"/><Core busy={added}/><span className="story-cable" aria-hidden="true"/>
    <ol className="story-feed" aria-live="polite">
      <li className="story-card"><small>First check</small>0 problems, 5 warnings</li>
      {added&&<><li className="story-card"><small>5 files added</small>Mtool checked again by itself</li>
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

type Chapter={id:string;tab:string;icon:string;title:string;text:string;link:[string,string];source:string;web?:boolean;dark?:boolean;view:()=>ReactNode};
const chapters:Chapter[]=[
  {id:'connect',tab:'Connect',icon:'M9 15l6-6M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3',title:'Connect your project. It keeps watching.',text:'Choose a folder once. Mtool checks it, then checks again by itself after a big change. Try it: add some files.',link:['Connect a folder','?projects'],source:'sample shop',view:Connect},
  {id:'website',tab:'Website',icon:'M3 5h18v14H3zM3 9h18',title:'Check a running website.',text:'Find broken links, accessibility gaps and pages that do not work on phones.',link:['Start a website check',hosted?'?site':'?projects'],source:'demo shop page',web:true,view:Website},
  {id:'security',tab:'Security',icon:'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',title:'See proof, not suspicion.',text:'Mtool runs a copy of your service, tries the attack and keeps what it saw.',link:['Examine a project','?projects'],source:'deliberately unsafe test service',dark:true,view:Security},
  {id:'review',tab:'Review',icon:'M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14',title:'32 roles. One review.',text:'The same evidence, read with the questions a product manager, a QA engineer or a CTO would ask.',link:['Review a project','?projects'],source:'Mtool reviewing itself',view:Review},
  {id:'trace',tab:'Trace',icon:'M3 12h4l3-8 4 16 3-8h4',title:'Follow the data to where it breaks.',text:'The order looked fine on screen. Change the quantity and see which stage disagrees.',link:['Trace a failure','?trace'],source:'demo shop',view:Trace},
  {id:'fix',tab:'Fix',icon:'M4 12l5 5L20 6',title:'Try to fool it.',text:'A fix has to pass on other cases, not only the one you saw. Pick a fix and watch.',link:['See investigations','?investigation'],source:'demo shop, code shortened',dark:true,view:Fix},
  {id:'recipes',tab:'Recipes',icon:'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',title:'Every bug becomes a test.',text:'Save a solved failure as a recipe. It runs again without AI and catches the bug if it returns.',link:['See your recipes','?recipes'],source:'demo shop',view:Recipes},
  {id:'toolbox',tab:'Toolbox',icon:'M3 8h18v12H3zM8 8V4h8v4M3 13h18',title:'30 tools. One place.',text:'Run the tools developers already trust and keep the results together. Some need their own setup or account.',link:['Browse the toolbox','?tools'],source:'Mtool toolbox',dark:true,view:Toolbox},
];
const PAUSE=8000;

export function Story(){
  const base=useId();
  const [active,show]=useState(0);
  // On a narrow screen the chapters differ in height, so changing them unasked would move the page.
  const [playing,play]=useState(()=>matchMedia('(min-width: 1081px) and (prefers-reduced-motion: no-preference)').matches);
  const [visible,see]=useState(false);
  const root=useRef<HTMLElement>(null),tabs=useRef<(HTMLButtonElement|null)[]>([]);
  const running=playing&&visible;
  useEffect(()=>{
    if(typeof IntersectionObserver==='undefined'||!root.current)return;
    const watch=new IntersectionObserver(([entry])=>see(entry.isIntersecting),{threshold:.45});
    watch.observe(root.current);
    return ()=>watch.disconnect();
  },[]);
  useEffect(()=>{
    if(!running)return;
    const timer=setTimeout(()=>show(index=>(index+1)%chapters.length),PAUSE);
    return ()=>clearTimeout(timer);
  },[running,active]);
  // Keep the active tab in view on a phone without moving the page.
  useEffect(()=>{
    const tab=tabs.current[active],list=tab?.parentElement;
    if(tab&&list&&list.scrollWidth>list.clientWidth)list.scrollTo?.({left:tab.offsetLeft-list.clientWidth/2+tab.offsetWidth/2,behavior:'smooth'});
  },[active]);
  function choose(index:number){play(false);show(index)}
  function keys(event:KeyboardEvent){
    const next={ArrowRight:active+1,ArrowLeft:active-1,Home:0,End:chapters.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    const index=(next+chapters.length)%chapters.length;
    choose(index);tabs.current[index]?.focus();
  }
  const chapter=chapters[active],View=chapter.view;
  return <section className="story" aria-labelledby={base+'title'} ref={root}>
    <div className="story-head"><h2 id={base+'title'}>One tool. Every check.</h2>
      <button type="button" className="story-play" aria-label={playing?'Pause the tour':'Play the tour'} onClick={()=>play(!playing)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={playing?'M8 5v14M16 5v14':'M8 5l11 7-11 7z'}/></svg></button></div>
    <div className="story-tabs" role="tablist" aria-label="What Mtool does" onKeyDown={keys}>
      {chapters.map((item,i)=><button type="button" role="tab" key={item.id} id={base+item.id} ref={node=>{tabs.current[i]=node}}
        aria-selected={i===active} aria-controls={base+'panel'} tabIndex={i===active?0:-1} onClick={()=>choose(i)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.icon}/></svg>{item.tab}
        {i===active&&running&&<i key={active} aria-hidden="true" style={{animationDuration:PAUSE+'ms'}}/>}</button>)}
    </div>
    <div className="story-stage" role="tabpanel" id={base+'panel'} aria-labelledby={base+chapter.id} data-dark={chapter.dark||undefined}
      onPointerDown={()=>play(false)} onFocus={()=>play(false)}>
      <div className="story-copy" key={chapter.id+'copy'}><h3>{chapter.title}</h3><p>{chapter.text}</p>
        <a href={destination(chapter.link[1])}>{chapter.link[0]} <span aria-hidden="true">→</span></a>
        <small>Recorded example: {chapter.source}.{hosted&&!chapter.web&&' Runs in the desktop version.'}</small></div>
      <div className="story-view" key={chapter.id}><View/></div>
    </div>
  </section>;
}
