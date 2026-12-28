import {useState} from 'react';

// Limit automatic drafts to a single literal field. Never rewrite files, remote
// responses, nested data, redacted inputs or unrelated properties.
function proposal(inputs:Record<string,string>){
  const match=/^\s*\{\s*"([a-zA-Z_][\w-]{0,60})"\s*:\s*(true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?)\s*\}\s*$/.exec(inputs.data);
  if(!match || /key|pass|secret|token|auth|credential|cookie/i.test(match[1]) ||
    !inputs.schema?.trim().startsWith('{') || inputs.schema.includes('[hidden]'))return;
  try {
    const schema=JSON.parse(inputs.schema);
    if(schema?.properties?.[match[1]]?.type!=='string')return;
    const data=inputs.data.replace(/(:\s*)(true|false|-?[\d.]+)/, '$1"$2"');
    return {field:match[1],before:match[2],data};
  } catch {return}
}

export function JsonRepair({inputs,busy,check}:{
  inputs:Record<string,string>;busy:boolean;check:(inputs:Record<string,string>)=>void
}){
  const [preview,setPreview]=useState(false);
  const draft=proposal(inputs);
  return <section className="json-repair" aria-label="JSON input">
    <h3>{/^https?:/i.test(inputs.data)?'API response':'Pasted JSON'} {draft && <code>· {draft.field}</code>}</h3>
    {draft ? <>
      <p>The schema expects a string. Review the value before running Ajv again. This only changes the input for a new check.</p>
      {!preview ? <button onClick={()=>setPreview(true)}>Review input change</button> : <>
        <pre dir="ltr">- {draft.field}: {draft.before}{'\n'}+ {draft.field}: "{draft.before}"</pre>
        <button disabled={busy} className="primary" onClick={()=>check({...inputs,data:draft.data})}>Apply to input and recheck</button>
        <button disabled={busy} onClick={()=>setPreview(false)}>Cancel</button>
      </>}
    </> : <p>Check the field in the finding against the JSON Schema. No automatic input change is available for this run.</p>}
  </section>;
}
