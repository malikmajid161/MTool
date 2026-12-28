import {useEffect,useState} from 'react';
import {DisclosureIcon} from './DisclosureIcon';
import type {ToolEvent,ToolInfo} from '../../contracts/toolbox';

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

export function ToolProgress({id,start,install}:{id:string;start:string;install?:ToolInfo['install']}) {
  const [now,tick]=useState(Date.now);
  const [phase,setPhase]=useState('Waiting for a step update');
  const [offline,setOffline]=useState(false);
  const [events,record]=useState<{at:number;label:string}[]>([]);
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
        const at=Date.parse(event.at);
        if(Number.isFinite(at)){
          setLast(at);
          const label=describe(event.step);
          record(rows=>rows.some(row=>row.at===at && row.label===label)
            ? rows : [{at,label},...rows].slice(0,8));
        }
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
    {phase==='Installing the tool' && install && <div className="package-flow">
      <strong><DisclosureIcon name="branch"/>{install.from}</strong>
      <div>{install.packages.map(pkg=><code key={pkg}>{pkg}</code>)}</div>
    </div>}
    <div className="event-list" role="log" aria-label="Latest tool events" aria-live="off">
      {events.map(row=><div key={row.at+row.label}>
        <DisclosureIcon name={row.label==='Installing the tool'?'setup':'terminal'}/>
        <span>{row.label}</span>
        <time dateTime={new Date(row.at).toISOString()}>{new Date(row.at).toLocaleTimeString()}</time>
      </div>)}
    </div>
  </section>;
}
