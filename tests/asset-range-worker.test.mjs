import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../public/sky-assets.js',import.meta.url),'utf8');
test('actual asset worker streams only the requested prefix and keeps 206, suffix and 416 semantics',async()=>{
 const listeners={},asset='/menu-media/background.mp4',origin='https://example.invalid';
 let pulls=0,cancelled=false;
 const row=[asset,0,128,'video/mp4','fixture-digest'];
 const make=()=>{
  const bytes=Uint8Array.from({length:128},(_,i)=>i);let offset=0;
  return new Response(new ReadableStream({
   pull(out){pulls++;if(offset===bytes.length){out.close();return}
    out.enqueue(bytes.subarray(offset,offset+8));offset+=8},
   cancel(){cancelled=true},
  }),{headers:{'Content-Length':128,'X-Sky-Digest':row[4]}});
 };
 const worker={self:{location:{origin},addEventListener(type,fn){listeners[type]=fn}},importScripts(){},
  SKY_PACK:{version:'asset-fixture',files:[row]},SkyAssetStore:{openState:async()=>null,storage:async()=>({read:async()=>make()})},
  URL,Response,Headers,ReadableStream};
 runInNewContext(source,worker);
 function fetchRange(range,method='GET'){
  let result;listeners.fetch({request:new Request(origin+asset,{method,headers:range?{Range:range}:{}}),clientId:'',
   respondWith(p){result=p}});return result;
 }
 const first=await fetchRange('bytes=4-13');
 assert.equal(first.status,206);assert.equal(first.headers.get('Content-Range'),'bytes 4-13/128');
 assert.deepEqual([...new Uint8Array(await first.arrayBuffer())],Array.from({length:10},(_,i)=>i+4));
 assert.ok(pulls<16&&cancelled);
 const suffix=await fetchRange('bytes=-3');
 assert.deepEqual([...new Uint8Array(await suffix.arrayBuffer())],[125,126,127]);
 assert.equal((await fetchRange('bytes=128-')).status,416);
 const head=await fetchRange(undefined,'HEAD');assert.equal(head.status,200);assert.equal(head.headers.get('Content-Length'),'128');
});
