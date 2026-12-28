import {expect,it} from 'vitest';

import {rank,followUp} from '../src/retrieve';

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
import {proposeLayout} from '../src/LayoutReview';
it('builds one reversible inline patch without replacing project colors',()=>{
  const original='<html><head><style>body{color:purple}</style></head><body><button>Save</button></body></html>';
  const {after,patch}=proposeLayout(original);
  expect(after.replace(patch,'')).toBe(original);
  expect(patch).toContain('44px');
  expect(patch).not.toContain('h1 {');
  expect(()=>proposeLayout(after)).toThrow();
  expect(()=>proposeLayout(original.replace('<body>','<body><script></script>'))).toThrow();
});
