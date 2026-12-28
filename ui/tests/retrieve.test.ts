import {expect,it} from 'vitest';
import {extractPage} from '../src/WebSources';
import {rank,followUp} from '../src/retrieve';

it('extracts readable content without executing markup',()=>{
  const text=extractPage('<title>Help</title><script>bad()</script><h1>Setup</h1><p>Use a folder</p>');
  expect(text).toContain('Use a folder');
  expect(text).not.toContain('bad()');
});
it('ranks a file name and carries context only for follow-ups',()=>{
  expect(rank('which file has route errors?', ['route.ts missing route','unrelated'])).toEqual([0]);
  expect(followUp('yr ache se ans do')).toBe(true);
  expect(followUp('open recipes')).toBe(false);
});
import {vi} from 'vitest';
import {synthesize} from '../src/retrieve';
it('limits the local agent to one manual lookup and releases the session',async()=>{
  const prompt=vi.fn().mockResolvedValueOnce('working case').mockResolvedValueOnce('Two baseline runs.');
  const destroy=vi.fn();
  vi.stubGlobal('LanguageModel',{availability:async()=>'available',create:async()=>({prompt,destroy})});
  try{
    await synthesize('How does tracing work?', ['Trace'],new AbortController().signal,true);
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(prompt.mock.calls[1][0]).toContain('working case do dafa');
    expect(destroy).toHaveBeenCalledOnce();
  }finally{vi.unstubAllGlobals()}
});
