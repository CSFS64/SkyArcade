import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync,unlinkSync,utimesSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import WebSocket from 'ws';
import {protocol} from '../public/fdm/engine.mjs';
test('maintenance stops admission, cancels safely, then revokes active HTTP, WS and companion credentials',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'sky-maintenance-api-')),flag=join(dir,'flag');
 const port=32700+Math.floor(Math.random()*500),ground=port+500,base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),SKY_GROUND_PORT:String(ground),
  SKY_DB:join(dir,'qa.sqlite'),SKY_MAINTENANCE_FLAG:flag,NODE_ENV:'test',SKY_TEST_MAINTENANCE_MS:'1300'},stdio:'ignore'});
 let ws;
 async function req(path,body,token,origin=base){
  const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
   ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(8000)});
  return {status:r.status,data:await r.json()};
 }
 async function call(path,body,token,origin){
  const {status,data}=await req(path,body,token,origin);assert.equal(status,200,path+' '+JSON.stringify(data));return data;
 }
 try{
  const health=await (async()=>{for(let n=0;n<65;n++){try{return await call('/api/health')}catch{}await delay(80)}assert.fail('server never started')})();
  const {token}=await call('/api/join',{name:'Maintenance QA',prepare:true});
  const scope=randomUUID().replaceAll('-','');const flight=await call('/api/civilian/begin',{protocol,flightNetVersion:1,flightNetScope:scope,mode:'solo'},token);
  const {code}=await call('/api/ground-station/pair',{},token);
  const groundBase='http://127.0.0.1:'+ground,grant=(await call('/api/pair',{code},undefined,groundBase)).token;
  ws=new WebSocket('ws://127.0.0.1:'+port+'/api/civilian/live',{origin:base});await once(ws,'open');
  let seq=0;
  async function send(){
   seq++;const wait=once(ws,'message');
   ws.send(JSON.stringify({protocol,world:health.world.revision,flightNetId:flight.net.id,flightNetScope:scope,token,inputSeq:seq,first:seq,rows:[[0,0,0,6500]]}));
   const [raw]=await wait;assert.equal(JSON.parse(String(raw)).status,200);
  }
  await send();
  writeFileSync(flag,'');
  const first=await call('/api/server-status',undefined,token);
  assert.equal(first.status,'maintenance');assert.equal((await req('/api/join',{name:'Blocked'})).status,503);
  assert.equal((await call('/api/server-status',undefined,grant,groundBase)).deadline,first.deadline);
  utimesSync(flag,new Date(),new Date());
  assert.equal((await call('/api/server-status',undefined,token)).deadline,first.deadline);
  await send();
  unlinkSync(flag);
  assert.equal((await call('/api/server-status')).status,'online');
  await delay(1450);
  await send();await call('/api/account',undefined,token);
  writeFileSync(flag,'');
  const next=await call('/api/server-status',undefined,token);
  assert.ok(next.deadline>first.deadline);
  const closed=once(ws,'close');
  await Promise.race([closed,delay(3500).then(()=>assert.fail('maintenance did not close the live socket'))]);
  const denied=await req('/api/account',undefined,token);assert.equal(denied.status,401);assert.equal(denied.data.code,'session_maintenance');
  assert.equal((await req('/api/telemetry',undefined,grant,groundBase)).status,401);
  unlinkSync(flag);
  assert.equal((await call('/api/server-status')).status,'online');
  assert.equal((await req('/api/account',undefined,token)).status,401);
  assert.ok((await call('/api/join',{name:'Readmitted'})).token);
 }finally{ws?.terminate();if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}rmSync(dir,{recursive:true,force:true});}
});
