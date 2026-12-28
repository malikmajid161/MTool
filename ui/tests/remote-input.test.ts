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
