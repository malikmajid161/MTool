import {useEffect,useRef,useState} from 'react';
import {animate} from 'animejs';
import './robot.css';
export function Robot(){
 const body=useRef<HTMLDivElement>(null);
 const [paused,setPaused]=useState(false);
 const [working,setWorking]=useState(false);
 useEffect(()=>{
 const read=()=>setWorking(!!document.querySelector('main [aria-busy="true"],main .processing-status,main .processing-panel,main fieldset:disabled'));
 const observer=new MutationObserver(read);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-busy','disabled']});read();
 return ()=>observer.disconnect();
 },[]);
 useEffect(()=>{
 const preference=matchMedia('(prefers-reduced-motion: reduce)');
 let animation:ReturnType<typeof animate>|undefined;
 function sync(){animation?.revert();if(!paused&&!preference.matches&&body.current)animation=animate(body.current,{translateX:working?[-7,7,-7]:[0,0],translateY:working?[0,-5,0]:[0,-2,0],rotate:working?[-5,5,-5]:[0,-2,0],duration:working?1400:2600,iterations:working?3:1,ease:'inOutSine'});}
 sync();preference.addEventListener('change',sync);
 return()=>{animation?.revert();preference.removeEventListener('change',sync)};
 },[working,paused]);
 return <div className="robot-companion" data-working={working}>
 <div className="robot-stage" aria-hidden="true"><div ref={body} className="robot-model">
 <i className="robot-antenna"/><div className="robot-head"><i className="robot-ear left"/><i className="robot-ear right"/>
 <div className="robot-visor"><i className="robot-eye"/><i className="robot-eye"/><i className="robot-smile"/></div><i className="robot-cheek left"/><i className="robot-cheek right"/></div>
 <div className="robot-body"><i/></div><i className="robot-hand left"/><i className="robot-hand right"/><i className="robot-foot left"/><i className="robot-foot right"/>
 </div><i className="robot-shadow"/></div>
 <span><strong>Project companion</strong><small>{working?'Following your check…':'Ready when you are'}</small></span>
 <button type="button" className="robot-motion" aria-label={paused?'Enable companion animation':'Pause companion animation'} aria-pressed={paused} title={paused?'Enable animation':'Pause animation'} onClick={()=>setPaused(v=>!v)}>{paused?'▷':'Ⅱ'}</button>
 </div>;
}
