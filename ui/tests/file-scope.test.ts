import {it,expect} from 'vitest';
import {inspectDocuments,scope} from '../src/fileScope';
it('identifies partial and unsupported types without calling them tested',()=>{
 expect(scope(['a.lua','b.txt','c.js','d.md','LICENSE']).map(x=>x.kind)).toEqual(['outside','outside','source','document','outside']);
});
it('checks skill metadata and links without interpreting code fences',()=>{
 const rows=inspectDocuments(new Map([['SKILL.md','---\nname: example\n---\n[missing](bad.md)\n~~~\n[example](fake.md)\n~~~'],['README.md','[skill](./SKILL.md)']]));
 expect(rows.issues.map(x=>x.line)).toEqual([1,4]);
 expect(rows.links).toBe(2);
});
