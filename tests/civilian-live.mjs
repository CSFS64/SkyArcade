// Integration test against the real installed Python/JSBSim worker, no mock engine.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const dir=mkdtempSync(join(tmpdir(),'sky-civilian-')),port=23500+Math.floor(Math.random()*1000),base=`http://127.0.0.1:${port}`;
let child;const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function start(){child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),SKY_DB:join(dir,'sky.sqlite')},stdio:'inherit'});for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)return;}catch{}await wait(50);}throw Error('server failed');}
async function stop(){if(child&&child.exitCode===null){const e=once(child,'exit');child.kill('SIGTERM');await e;}}
async function req(path,body,token){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Error(JSON.stringify(j));return j;}
try{await start();const a=await req('/api/join',{name:'Civil A'}),b=await req('/api/join',{name:'Civil B'});let initial=await req('/api/civilian/begin',{},a.token);await req('/api/civilian/begin',{},b.token);assert.equal(initial.state.gameAircraft.nominalMassKg,330);assert.deepEqual(initial.state.gameAircraft.cruiseKmh,[140,180]);assert.ok(Number.isFinite(initial.state.gameSpeedKmh));let r=initial;for(let i=0;i<12;i++){await wait(50);r=await req('/api/civilian/step',{controls:{aileron:.15,elevator:0,rudder:0,throttle:initial.state.power}},a.token);}assert.ok(Math.hypot(r.state.x-initial.state.x,r.state.z-initial.state.z)>1);assert.ok(Math.abs(Math.hypot(r.state.qx,r.state.qy,r.state.qz,r.state.qw)-1)<1e-7);const peers=await req('/api/state',undefined,b.token);assert.equal(peers.peers.find(p=>p.id===a.player.id).x,r.state.x);await stop();await start();const restored=await req('/api/join',{token:a.token});assert.equal(restored.player.x,r.state.x);assert.equal(restored.player.qw,r.state.qw);console.log('PASS: real stock Rascal 110 simulation, two sessions, pose synchronization, persistent pose after restart');}finally{await stop();rmSync(dir,{recursive:true,force:true});}
