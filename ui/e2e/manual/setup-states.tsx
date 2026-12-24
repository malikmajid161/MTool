import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ToolchainSetup} from '../../src/ToolchainSetup';
import '../../src/styles.css';
let scenario='passed';
window.fetch=async(url,init)=>{
 if(String(url).endsWith('/setup-plans'))return Response.json({plan_id:'fixture-plan',folder:'/manual-fixture',note:'TEST FIXTURE ONLY — no installation or file changes',files:[{path:'eslint.config.js',content:'// fixture config'}],dev_dependencies:{eslint:'9'},scripts:{lint:'eslint .'},install:['npm','install'],check:['eslint','.']});
 if(String(url).endsWith('/apply'))return Response.json({status:'done',message:'Fixture command completed',...(scenario==='unknown'?{}:{source_clean:scenario==='passed'}),check_output:scenario==='issues'?'bad.js:1 no-undef':'Fixture output'});
 return Response.json({examination_id:'fixture-report'});
};
function Harness(){
 const [current,setCurrent]=useState('passed');
 return <main><h1>Manual setup result fixtures</h1><p>Visual interaction test only. No real files or commands.</p>
 {['passed','issues','unknown'].map(s=><button key={s} onClick={()=>{scenario=s;setCurrent(s)}}>{s} fixture</button>)}
 <ToolchainSetup key={current} id="fixture" area="lint"/>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
