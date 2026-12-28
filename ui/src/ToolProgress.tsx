import {useEffect,useState} from 'react';
import type {ToolEvent} from '../../contracts/toolbox';

const phases = new Set([
  'Running the tests','Working in the browser','Starting Storybook',
  'Measuring the page. This takes about 30 seconds','Running the collection',
  'Microcks is testing','Sending invented requests','Starting an empty PostgreSQL',
  'Asking the model','The model is thinking'
]);

// Tool events can contain raw URLs or targets. Only display known phase text.
function describe(step:string) {
  if (phases.has(step)) return step;
  const part=/^Step (\d+) of (\d+):/.exec(step);
  if (part) return 'Step '+part[1]+' of '+part[2];
  if (step.startsWith('Installing ')) return 'Installing the tool';
  if (/^(GET|POST|PUT|PATCH|DELETE|HEAD) /.test(step)) return 'Sending a request';
  return 'Activity received';
}

export function duration(ms:number) {
  const secs=Math.max(0,Math.floor(ms/1000));
  return Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
}

export function ToolProgress({id,start}:{id:string;start:string}) {
  const [now,tick]=useState(Date.now);
  const [phase,setPhase]=useState('Waiting for a step update');
  const [offline,setOffline]=useState(false);
  const [last,setLast]=useState<number>();
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),1000);
    const source=new EventSource('/api/tool-runs/'+encodeURIComponent(id)+'/events');
    source.onopen=()=>setOffline(false);
    source.onerror=()=>setOffline(true);
    source.onmessage=message=>{
      let event:ToolEvent;
      try { event=JSON.parse(message.data); } catch { return; }
      if(event?.type==='done') {
        source.close();
        setOffline(false);
        setPhase('Retrieving the result');
      } else if(event?.type==='progress' && typeof event.step==='string') {
        setOffline(false);
        setPhase(describe(event.step));
        if(Number.isFinite(Date.parse(event.at))) setLast(Date.parse(event.at));
      }
    };
    return ()=>{clearInterval(timer);source.close()};
  },[id]);
  const began=Date.parse(start);
  const match=!offline && /^Step (\d+) of (\d+)$/.exec(phase);
  const index=match ? Number(match[1]) : 0;
  const count=match ? Number(match[2]) : 0;
  const numbered=index>0 && index<=count && Number.isSafeInteger(count);
  return <section className="run-progress" data-offline={offline} aria-label="Tool progress">
    <div className="stream-caption">
      <strong role="status">{offline?'Live stream interrupted. Checking run status.':phase}</strong>
      <span role="timer">Elapsed {Number.isFinite(began)?duration(now-began):'unavailable'}</span>
    </div>
    {numbered ? <meter aria-label="Current step" min={1} max={count} value={index} aria-valuenow={index}/> :
      <div className="stream-track" aria-hidden="true"><i/></div>}
    <small>{last!==undefined?'Last update '+duration(now-last)+' ago':'Waiting for the first update'}</small>
  </section>;
}
