import {useEffect,useState} from 'react';
import {synthesize} from './retrieve';

export function LocalAnswer({question,evidence,manual=false}:{manual?:boolean;question:string;evidence:string[]}){
  const [answer,set]=useState('');
  const [refs,setRefs]=useState<{line:number;text:string}[]>([]);
  const key=JSON.stringify(evidence);
  useEffect(()=>{
    const c=new AbortController();
    const timeout=setTimeout(()=>c.abort(),15000);
    set('');
    setRefs([]);
    void synthesize(question,JSON.parse(key),c.signal,manual,setRefs).then(v=>{if(v&&!c.signal.aborted)set(v)})
      .catch(()=>{}).finally(()=>clearTimeout(timeout));
    return ()=>{clearTimeout(timeout);c.abort()};
  },[key,question,manual]);
  return answer?<div className="local-answer"><strong>On-device summary</strong><p>{answer}</p>{refs.map(r=><details key={r.line}><summary>README · line {r.line}</summary>{r.text}</details>)}</div>:null;
}
