// @vitest-environment node
import {test,vi} from 'vitest';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import scan from '../hosted-api/scan.mjs';
vi.mock('node:dns/promises',()=>({resolve4:async()=>['1.1.1.1']}));
vi.mock('node:https',()=>({get:(url,opts,callback)=>{
 const response=Readable.from([Buffer.from(url.pathname==='/'?'<a href="/ok">OK</a><a href="/gone">Missing</a><a href="https://outside.org/">external</a>':'<a href="/">Home</a>')]);
 response.statusCode=url.pathname==='/gone'?404:200;
 response.headers={'content-type':'text/html'};
 queueMicrotask(()=>callback(response));
 return new EventEmitter();
}}));
import assert from 'node:assert/strict';
import {publicIPv4,inspect,allowed} from '../hosted-api/scan.mjs';
test('streams two pages and a broken link without following cycles or external links',async()=>{
 const events=[];
 const response=Object.assign(new EventEmitter(),{setHeader(){},write(line){events.push(JSON.parse(line))},end(){}});
 await scan({method:'POST',headers:{host:'test.local',origin:'https://test.local','content-type':'application/json'},body:{url:'https://example.org/',permission:true}},response);
 assert.deepEqual(events.at(-1),{type:'done',done:3,found:3});
 assert.equal(events.filter(e=>e.status===200).length,2);
 assert.equal(events.find(e=>e.path==='/gone'&&e.type==='page').issues[0],'HTTP 404');
});
test('rejects private and metadata addresses',()=>{
 for(const ip of ['127.0.0.1','192.168.1.1','10.0.0.1','169.254.169.254','100.64.0.1','::1','0.0.0.0'])assert.equal(publicIPv4(ip),false);
 assert.equal(publicIPv4('1.1.1.1'),true);
 for(const u of ['file:///foo','https://x:x@example.org','https://localhost','http://example.org','https://example.org:8443'])assert.throws(()=>allowed(u));
});
test('follows unique same-site links and checks markup',()=>{
 const page=inspect('<title>Example</title><a href="/a#one">a</a><a href="/a">b</a><a href="https://other.org">other</a><img>','https://example.org/');
 assert.deepEqual(page.links,['https://example.org/a']);
 assert.ok(page.issues.some(s=>s.includes('alt')));
});
