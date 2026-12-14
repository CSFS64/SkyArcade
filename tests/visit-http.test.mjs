import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:net';
async function freePort(){
 const s=createServer();await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve);});
 const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port;
}
test('scenery test is opt-in and replaces the root only with --visit',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'sky-visit-'));
 let child;
 async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}}
 async function start(visit){
  const port=await freePort(),base='http://127.0.0.1:'+port;
  child=spawn(process.execPath,['server.mjs',...(visit?['--visit']:[])],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),SKY_DB:join(dir,'test.sqlite'),SKY_SPAWN:'saved'},stdio:['ignore','ignore','ignore']});
  for(let i=0;i<100;i++){if(child.exitCode!==null)break;try{if((await fetch(base+'/api/health')).ok)return base;}catch{}await new Promise(r=>setTimeout(r,50));}
  throw Error('Server not ready');
 }
 const post=(base,path,body)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 try{
  let base=await start(false);
  assert.equal((await(await fetch(base+'/api/health')).json()).externalViewAllowed,false);
  assert.match(await(await fetch(base+'/')).text(),/id="join"/);
  for(const path of ['/visit','/visit.html','/visit.mjs','/visit-motion.mjs','/visit.css'])assert.equal((await fetch(base+path)).status,404,path);
  assert.equal((await post(base,'/api/visit/ambient',{})).status,404);
  await stop();
  base=await start(true);
  assert.equal((await(await fetch(base+'/api/health')).json()).externalViewAllowed,true);
  assert.match(await(await fetch(base+'/')).text(),/id="visitView"/);
  assert.equal((await fetch(base+'/visit.mjs')).status,200);
  assert.equal((await post(base,'/api/visit/ambient',{})).status,400);
  // Flights run in the same world: the flight menu moves to /fly and joining works.
  assert.match(await(await fetch(base+'/fly')).text(),/id="join"/);
  assert.equal((await post(base,'/api/join',{})).status,200);
  assert.equal((await fetch(base+'/api/clock')).status,200);
  const {world}=await(await fetch(base+'/api/health')).json();
  const first=await post(base,'/api/visit/ambient',{id:'a'.repeat(32),x:world.spawn.x,y:0,z:world.spawn.z,yaw:1,speed:1.4,seq:-1});assert.equal(first.status,200);
  assert.ok(Array.isArray((await first.json()).peers));
  // A second walker sees the first by its public id only, near the ground; flights see both.
  const second=await(await post(base,'/api/visit/ambient',{id:'b'.repeat(32),x:world.spawn.x+5,z:world.spawn.z,seq:-1})).json();
  assert.equal(second.walkers.length,1);assert.ok(second.walkers[0].id.startsWith('w-')&&!second.walkers[0].id.includes('a'.repeat(8)));assert.equal(second.walkers[0].speed,1.4);
  const flyer=await(await post(base,'/api/join',{})).json();assert.equal(flyer.walkers.length,2);
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
