import {expect,it} from 'vitest';
import {repository,webAddress} from '../src/remote-input';
it('accepts a public repository slug or GitHub URL',()=>{
 expect(repository('https://github.com/octocat/Hello-World.git')).toBe('octocat/Hello-World');
 expect(repository('octocat/Hello-World')).toBe('octocat/Hello-World');
 for(const invalid of ['https://other.com/org/repo','user/..','user/repo/issues','user/repo?token=x'])expect(()=>repository(invalid)).toThrow();
});
it('accepts a public HTTPS address and rejects local addresses and credentials',()=>{
 expect(webAddress('example.com')).toBe('https://example.com/');
 for(const bad of ['http://example.com','https://u:p@example.com','localhost','127.0.0.1','https://[::1]','data:text/html,foo'])expect(()=>webAddress(bad)).toThrow();
});
import {vi} from 'vitest';
import {scanRepository} from '../src/remote-input';
it('reads beyond five files and accounts for unsupported entries',async()=>{
 const sha='a'.repeat(40);
 const tree=Array.from({length:9},(_,i)=>({type:'blob',path:i+'.js',size:10,sha}));
 const request=vi.spyOn(globalThis,'fetch').mockImplementation(async url=>String(url).includes('/commits/')?Response.json({sha,commit:{tree:{sha}}}):String(url).includes('/trees/')?Response.json({tree:[...tree,{type:'blob',path:'photo.png',size:20}]}):new Response('let a = 1;'));
 const result=await scanRepository('owner/repo',()=>{},new AbortController().signal);
 expect(result.checked).toBe(9);
 expect(result.skipped).toBe(1);
 request.mockRestore();
});
