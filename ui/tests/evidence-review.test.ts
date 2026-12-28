import {it,expect} from 'vitest';
import {auditFiles} from '../src/evidence-review';
import type {HealthProblem} from '../../contracts/health';
it('compares the actual line, reports mismatches and leaves unsupported claims open',async()=>{
  const p={id:'h1',title:'An error is caught and thrown away',place:{file:'a.js',line:1},more_places:[{file:'a.js',line:2}]} as HealthProblem;
  const audit=await auditFiles(['a.js'],[p,{...p,id:'h2',title:'Other'}],[
    {path:'a.js',size:50,text:async()=>'try {} catch {}\ncatch { log() }'},
    {path:'README.md',size:1},{path:'secret.pdf',size:1},{path:'.env',size:1}
  ]);
  expect(audit.excluded.map(x=>x.reason)).toEqual([expect.stringMatching(/document/i),expect.stringMatching(/PDF/),expect.stringMatching(/environment/i)]);
  expect(audit.checks.map(x=>x.state)).toEqual(['Matches','Differs','Unconfirmed']);
  expect(audit.missing).toEqual([]);
});
