import {useEffect, useRef, useState} from 'react';
import {Signal} from './Signal';
import './robot.css';

const messages: Record<string,string> = {
  running:'Review in progress', finished:'Review finished', error:'Review error',
  offline:'Waiting for an update', pending:'Request sent', loading:'Working…',
  inventory:'Inventory ready', browsing:'Browsing folders', problem:'Check the message',
  Website:'Website review', Files:'File review', GitHub:'Repository review', Analyze:'Source analysis', 'Scan folder':'Folder inventory',
  'Project setup':'Configuration',
};

export function Robot({task}:{task:string}) {
 const host = useRef<HTMLDivElement>(null);
 const [paused,setPaused] = useState(false);
 const [mode,setMode] = useState('idle');
 useEffect(()=>{
   const panel = host.current?.parentElement?.querySelector('.hub-main');
   if (!panel) return;
   const visible = (selector:string) => Array.from(panel.querySelectorAll<HTMLElement>(selector))
     .find(node => !node.closest('[hidden]'));
   const read = () => {
     const review = visible('[data-review]')?.dataset.review;
     const scan = visible('[data-scan]')?.dataset.scan;
     setMode(review || scan || (visible('[role=alert]') ? 'problem'
       : visible('fieldset:disabled,[aria-busy=true],.processing-status') ? 'loading'
       : visible('.setup-folders') ? 'browsing' : 'idle'));
   };
   const observer = new MutationObserver(read);
   observer.observe(panel,{subtree:true,childList:true,attributes:true,
     attributeFilter:['aria-busy','disabled','hidden','data-review','data-scan']});
   read();
   return ()=>observer.disconnect();
 },[task]);
 return <div ref={host} className="robot-companion" data-mode={mode} data-paused={paused}>
 <Signal task={task} key={task} />
 <div className="robot-stage" aria-hidden="true"><div key={task+mode} className="robot-model">
 <i className="robot-antenna"/><div className="robot-head"><i className="robot-ear left"/><i className="robot-ear right"/>
 <div className="robot-visor"><i className="robot-eye"/><i className="robot-eye"/><i className="robot-smile"/></div><i className="robot-cheek left"/><i className="robot-cheek right"/></div>
 <div className="robot-body"><i/></div><i className="robot-hand left"/><i className="robot-hand right"/><i className="robot-foot left"/><i className="robot-foot right"/>
 </div><i className="robot-shadow"/></div>
 <span><strong>Project companion</strong><small>{messages[mode] || messages[task]}</small></span>
 <button type="button" className="robot-motion" aria-label={paused?'Enable companion animation':'Pause companion animation'} aria-pressed={paused} title={paused?'Enable animation':'Pause animation'} onClick={()=>setPaused(v=>!v)}>{paused?'\u25b6':'\u2161'}</button>
 </div>;
}
