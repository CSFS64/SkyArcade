import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {protocol} from '../public/fdm/engine.mjs';

test('real server reissues solo and shared team missions on each new takeoff',async()=>{
 const d=mkdtempSync(join(tmpdir(),'sky-sorties-')),port=31200+Math.floor(Math.random()*900),flag=join(d,'maintenance.flag');
 const base='http://127.0.0.1:'+port,child=spawn(process.execPath,['server.mjs'],{
  env:{...process.env,PORT:String(port),SKY_GROUND_PORT:'0',SKY_DB:join(d,'state.sqlite'),SKY_MAINTENANCE_FLAG:flag},stdio:'ignore'});
 async function request(path,body,token){
  const req=await fetch(base+path,{method:body===undefined?'GET':'POST',signal:AbortSignal.timeout(10000),
   headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {req,data:await req.json()};
 }
 async function call(path,body,token){
  const {req,data}=await request(path,body,token);assert.ok(req.ok,path+' '+req.status+' '+JSON.stringify(data));return data;
 }
 async function until(fn){
  for(let i=0;i<50;i++){const result=await fn();if(result)return result;await wait(150)}
  assert.fail('Timed out while waiting for the new board');
 }
 const points=round=>round.targets.filter(t=>!t.closed);
 const ids=round=>points(round).map(t=>t.id);
 try{
  const {world}=await until(()=>call('/api/health').catch(()=>null));
  const create=async name=>{
   const {token}=await call('/api/join',{name,prepare:true});
   return (path,body)=>call(path,body,token);
  };
  const A=await create('QA Pilot A'),B=await create('QA Pilot B');
  const start=async(p,mode)=>{
   const launch=await p('/api/civilian/begin',{mode,protocol,flightNetVersion:1,flightNetScope:randomUUID().replaceAll('-',''),hold:true});
   const identity={flightNetId:launch.net.id,flightNetScope:launch.net.scope};
   let seq=0;
   return {identity,state:launch.state,step:()=>{seq++;return p('/api/civilian/step',{...identity,protocol,world:world.revision,inputSeq:seq,first:seq,rows:[[0,0,0,6500]]});}};
  };
  const board=async(p,previous=[])=>until(async()=>{
   const {round}=await p('/api/missions'),next=ids(round);
   return next.length>0&&next.every(id=>!previous.includes(id))?round:null;
  });
  let a=await start(A,'solo'),b=await start(B,'solo');
  await Promise.all([a.step(),b.step()]);
  const [a1,b1]=await Promise.all([board(A),board(B)]);
  assert.equal(a1.team,false);assert.equal(b1.team,false);
  assert.ok(ids(a1).every(id=>!ids(b1).includes(id)));
  await A('/api/civilian/exit',a.identity);
  const old=a;a=await start(A,'solo');
  assert.notEqual(a.identity.flightNetId,old.identity.flightNetId);
  await a.step();
  const a2=await board(A,ids(a1));
  assert.ok(points(a2).every(t=>t.assigned));assert.deepEqual(ids((await B('/api/missions')).round),ids(b1));
  await Promise.all([A('/api/civilian/exit',a.identity),B('/api/civilian/exit',b.identity)]);
  const {team}=await A('/api/team',{action:'create'});
  const startPoint=world.spawn;
  await A('/api/team',{action:'spawn',mode:'manual',x:startPoint.x,z:startPoint.z});
  a=await start(A,'team');await a.step();
  const team1=await board(A);assert.equal(team1.team,true);
  await B('/api/team',{action:'join',code:team.code});
  assert.deepEqual(ids((await B('/api/missions')).round),ids(team1));
  assert.deepEqual(ids((await A('/api/missions')).round),ids(team1));
  await B('/api/team',{action:'spawn',mode:'follow'});
  b=await start(B,'team');await b.step();
  const team2=await board(B,ids(team1));
  assert.deepEqual(ids((await A('/api/missions')).round),ids(team2));
  await A('/api/civilian/exit',a.identity);
  const shifted=startPoint.x+3000<world.bounds.maxX*world.tileSize-200?startPoint.x+3000:startPoint.x-3000;
  await A('/api/team',{action:'spawn',mode:'manual',x:shifted,z:startPoint.z});
  const previous=a;a=await start(A,'team');assert.ok(Math.hypot(a.state.x-previous.state.x,a.state.z-previous.state.z)>1000);
  await Promise.all([a.step(),b.step()]);
  const team3=await board(A,ids(team2));
  assert.deepEqual(ids((await B('/api/missions')).round),ids(team3));
  writeFileSync(flag,'');
  const paused=await request('/api/server-status');assert.equal(paused.data.status,'maintenance');assert.ok(paused.data.deadline>paused.data.serverTime);assert.equal(paused.req.headers.get('cache-control'),'no-store');
  assert.equal((await request('/api/join',{name:'Blocked QA'})).req.status,503);
  await a.step();await A('/api/civilian/exit',a.identity);
  unlinkSync(flag);assert.equal((await call('/api/server-status')).status,'online');
  assert.ok(await create('Recovered QA'));
  const icon=await fetch(base+'/favicon.svg');assert.equal(icon.status,200);assert.match(icon.headers.get('content-type'),/image\/svg\+xml/);assert.match(await icon.text(),/viewBox="0 0 201 200"/);
 }finally{const done=once(child,'exit');if(child.exitCode===null){child.kill();await done}rmSync(d,{recursive:true,force:true});}
});
