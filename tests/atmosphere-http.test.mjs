import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:net';

test('atmosphere module is actually served over HTTP with JavaScript MIME', async()=>{
 const probe=createServer();
 probe.listen(0,'127.0.0.1');await once(probe,'listening');
 const port=probe.address().port;await new Promise((r,j)=>probe.close(e=>e?j(e):r()));
 const dir=mkdtempSync(join(tmpdir(),'sky-atmosphere-'));
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),SKY_DB:join(dir,'test.sqlite')},stdio:['ignore','pipe','pipe']});
 const base=`http://127.0.0.1:${port}`;
 try {
  let ready=false;
  for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,50));}
  assert.ok(ready,'server started');
  const res=await fetch(base+'/atmosphere.mjs');
  assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/^text\/javascript/);
  assert.equal(await res.text(),readFileSync('public/atmosphere.mjs','utf8'));
  assert.equal((await fetch(base+'/not-a-module.mjs')).status,404);
  for(const path of ['/world-light.mjs','/visual-lighting.mjs']){const r=await fetch(base+path);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/^text\/javascript/);assert.equal(await r.text(),readFileSync('public'+path,'utf8'));}
  const {clockEpoch,defaultClock}=await import('../world-clock-store.mjs');const a=Date.now(),clock=await fetch(base+'/api/clock');assert.equal(clock.status,200);const c=await clock.json();assert.equal(c.rate,48);assert.equal(c.mode,'running');assert.ok(c.epochMs>=clockEpoch(defaultClock(),a)-48000&&c.epochMs<=clockEpoch(defaultClock(),Date.now())+48000);
 } finally {
  if(child.exitCode===null&&child.signalCode===null){const ended=once(child,'exit');child.kill('SIGTERM');await ended;}
  rmSync(dir,{recursive:true,force:true});
 }
});
