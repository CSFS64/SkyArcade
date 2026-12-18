import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {clientUpdate} from '../client-update.mjs';

test('no-store release page, version-specific verified delta allowlist, no source/API expansion',async()=>{
 const root=mkdtempSync(join(tmpdir(),'sky-updates-route-'));
 const version='0123456789abcdef', body=Buffer.from('delta fixture');
 const hash=createHash('sha256').update(body).digest('hex');
 const put=(path,bytes)=>writeFileSync(join(root,path),bytes);
 mkdirSync(join(root,'public/preload'),{recursive:true});
 mkdirSync(join(root,'client-delta',version),{recursive:true});
 put('public/index.html','<!doctype html><meta charset="utf-8"><p>launch</p>');
 const catalog={version,size:body.length,files:[['/assets/demo.bin',0,body.length,'application/octet-stream',hash]]};
 put('public/preload/catalog.js','self.SKY_PACK='+JSON.stringify(catalog)+';');
 put('public/welcome.js','old');
 put('client-delta/'+version+'/'+hash,body);
 put('client-delta/'+version+'/manifest.json',JSON.stringify({version,digests:[hash]}));
 const routes={'/':['public/index.html','text/html'],'/welcome.js':['public/welcome.js','text/javascript']};
 const a=clientUpdate(root,routes,null);
 const b=clientUpdate(root,routes,{'public/welcome.js':'compiled'});
 assert.notEqual(a.release,b.release);
 const srv=createServer((req,res)=>{if(!a.serve(req,res,new URL(req.url,'http://x').pathname)){res.writeHead(404).end()}});
 srv.listen(0,'127.0.0.1');
 await once(srv,'listening');
 const base='http://127.0.0.1:'+srv.address().port,delta='/preload/delta/'+version+'/';
 try{
  const html=await fetch(base+'/');
  assert.equal(html.headers.get('cache-control'),'no-store');
  assert.match(await html.text(),new RegExp(a.release));
  const manifest=await fetch(base+delta+'manifest.json');
  assert.equal(manifest.headers.get('cache-control'),'no-store');
  assert.deepEqual(await manifest.json(),{version,digests:[hash]});
  const file=await fetch(base+delta+hash);
  assert.match(file.headers.get('cache-control'),/immutable/);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),body);
  assert.equal((await fetch(base+delta+hash,{method:'HEAD'})).headers.get('content-length'),String(body.length));
  assert.equal((await fetch(base+delta+hash,{method:'POST'})).status,405);
  for(const url of ['/assets/demo.bin',delta+'0'.repeat(64),'/preload/delta/ffffffffffffffff/'+hash,delta+'%2f'+hash,'/api/account']){
   assert.equal((await fetch(base+url)).status,404);
  }
  put('client-delta/'+version+'/manifest.json',JSON.stringify({version,digests:['f'.repeat(64)]}));
  assert.throws(()=>clientUpdate(root,routes,null),/Unexpected asset/);
 }finally{await new Promise(resolve=>srv.close(resolve));rmSync(root,{recursive:true,force:true})}
});
