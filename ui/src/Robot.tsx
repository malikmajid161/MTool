import {useEffect,useRef,useState} from 'react';
import {animate} from 'animejs';
import './robot.css';
export function Robot(){
 const art=useRef<SVGSVGElement>(null);
 const [motion,setMotion]=useState(true);
 useEffect(()=>{
 const preference=matchMedia('(prefers-reduced-motion: reduce)');
 let animation:ReturnType<typeof animate>|undefined;
 function sync(){animation?.revert();if(motion&&!preference.matches&&art.current)animation=animate(art.current,{translateY:[0,-4,0],rotate:[0,-3,0],duration:1800,iterations:2,ease:'inOutSine'});}
 sync();preference.addEventListener('change',sync);
 return ()=>{animation?.revert();preference.removeEventListener('change',sync)};
 },[motion]);
 return <div className="robot-companion">
 <svg ref={art} viewBox="0 0 80 80" width="48" height="48" aria-hidden="true">
 <path d="M40 18V9" stroke="currentColor" strokeWidth="3"/><circle cx="40" cy="7" r="4" fill="#F4B860"/>
 <rect x="13" y="20" width="54" height="43" rx="17" fill="var(--surface)" stroke="currentColor" strokeWidth="3"/>
 <rect x="21" y="29" width="38" height="22" rx="9" fill="currentColor"/>
 <circle cx="31" cy="39" r="4" fill="var(--surface)"/><circle cx="49" cy="39" r="4" fill="var(--surface)"/>
 <path d="M33 56q7 5 14 0M23 66v6M57 66v6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
 </svg>
 <span><strong>Project companion</strong><small>Review. Approve. Recheck.</small></span>
 <button type="button" aria-pressed={!motion} onClick={()=>setMotion(v=>!v)}>{motion?'Pause motion':'Enable motion'}</button>
 </div>;
}
