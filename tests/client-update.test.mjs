import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {clientUpdate} from '../client-update.mjs';

test('versioned external ZIP links, wrong target and retired binary routes fail closed',async()=>{
 const root=mkdtempSync(join(tmpdir(),'sky-zip-index-'));
 const version='3333333333333333',a='1111111111111111',b='2222222222222222';
 const hash=createHash('sha256').update('asset fixture').digest('hex');
 const put=(path,bytes)=>writeFileSync(join(root,path),bytes);
 mkdirSync(join(root,'public/preload'),{recursive:true});mkdirSync(join(root,'client-delta',version),{recursive:true});
 put('public/index.html','<!doctype html><meta charset="utf-8"><p>launch</p>');
 const catalog={version,size:7,files:[['/assets/demo.bin',0,7,'application/octet-stream',hash]]};
 put('public/preload/catalog.js','self.SKY_PACK='+JSON.stringify(catalog)+';');
 put('public/welcome.js','old');put('client-delta/'+version+'/'+hash,'not downloadable');
 const routes={'/':['public/index.html','text/html'],'/welcome.js':['public/welcome.js','text/javascript']};
 const game=clientUpdate(root,routes,null),compiled=clientUpdate(root,routes,{'public/welcome.js':'compiled'});
 assert.notEqual(game.release,compiled.release);
 const link=(source,name)=>({url:'https://downloads.example.invalid/'+name,paths:['/assets/demo.bin'],
  archive:{name:'SkyArcade-'+source+'-to-'+version+'.zip',size:30,offset:9,compressed:5,length:7,digest:hash}});
 const spec={target:version,full:{url:'https://downloads.example.invalid/full-c.zip'},deltas:{[a]:link(a,'old-a-new-c.zip'),[b]:link(b,'old-b-new-c.zip')}};
 const srv=createServer((req,res)=>{if(!game.serve(req,res,new URL(req.url,'http://x').pathname))res.writeHead(404).end()});
 srv.listen(0,'127.0.0.1');await once(srv,'listening');
 const base='http://127.0.0.1:'+srv.address().port;
 try{
  const html=await fetch(base+'/');
  assert.equal(html.headers.get('cache-control'),'no-store');assert.match(await html.text(),new RegExp(game.release));
  assert.equal((await fetch(base+'/preload/release.json')).status,503);
  put('resource-release.json',JSON.stringify(spec));
  const index=await fetch(base+'/preload/release.json'),published=await index.json();
  assert.equal(index.headers.get('cache-control'),'no-store');
  assert.match(published.deltas[a].url,/old-a-new-c\.zip$/);assert.match(published.deltas[b].url,/old-b-new-c\.zip$/);
  for(const path of ['/preload/delta/'+version+'/manifest.json','/preload/delta/'+version+'/'+hash,'/assets/demo.bin'])assert.equal((await fetch(base+path)).status,404);
  put('resource-release.json',JSON.stringify({...spec,target:a}));
  const invalid=await fetch(base+'/preload/release.json');assert.equal(invalid.status,503);assert.deepEqual((await invalid.json()).deltas,{});
  put('resource-release.json',JSON.stringify({...spec,deltas:{[a]:{...link(a,'old-a-new-c.zip'),url:'https://127.0.0.1/same.zip'}}}));
  assert.equal((await fetch(base+'/preload/release.json')).status,503);
 }finally{await new Promise(resolve=>srv.close(resolve));rmSync(root,{recursive:true,force:true});}
});
