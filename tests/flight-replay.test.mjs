import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,protocol,pack} from '../public/fdm/engine.mjs';
import {FlightLink} from '../public/fdm/link.mjs';
import {makeReplay,enqueue,consume} from '../flight-replay.mjs';
import {CivilianFDM} from '../fdm.mjs';

const start={x:125,y:650,z:800,seed:31,time:547};
test('identical controls agree with native 120 Hz Rascal including neutral drift',async t=>{
 const m=await createEngine(),f=new CivilianFDM();
 t.after(()=>f.stop());
 m.begin(start);
 await f.call({op:'begin',id:'native',...start,weather:m.weather});
 let pos=0,angle=0;
 for(let i=0;i<600;i++){
  const row=pack({aileron:i<120?0:.12*Math.sin(i/50),elevator:i<120?0:.04*Math.cos(i/30),rudder:i<120?0:.03,throttle:.65});
  const v=m.advance(row);
  const [aileron,elevator,rudder,throttle]=row.map(x=>x/10000);
  const p=await f.call({op:'step',id:'native',controls:{aileron,elevator,rudder,throttle},weather:m.weather,ticks:2});
  if(i===119)assert.ok(Math.abs(v.bank)>.1);
  pos=Math.max(pos,Math.hypot(v.x-p.x,v.y-p.y,v.z-p.z));
  angle=Math.max(angle,...['pitch','bank','heading'].map(k=>Math.abs(v[k]-p[k])));
 }
 t.diagnostic(JSON.stringify({maxMetres:pos,maxRadians:angle}));
 assert.ok(pos<.01&&angle<.001);
});
test('out-of-order, duplicate, forged and excessive samples cannot advance or replace committed input',async()=>{
 const r=await makeReplay(start),row=[0,0,0,6500],rows=Array(60).fill(row);
 assert.equal(enqueue(r,61,rows,0),true);assert.equal(r.received,0);
 for(const bad of [[1,2,3,-1],[1,2,10001,3],[null,2,3,4],{},[1,2,3,4.1]])assert.equal(enqueue(r,1,[bad],0),false);
 assert.equal(enqueue(r,1,Array(121).fill(row),0),false);
 enqueue(r,1,rows,0);enqueue(r,1,[[1000,0,0,6500]],0);
 assert.deepEqual(r.queue[0],row);assert.equal(r.received,60);
 while(true){const b=consume(r,0);if(!b)break;r.applied+=b.count}
 assert.equal(r.applied,9);
});
test('offline flight advances locally, missing controls replay exactly and divergence fails closed',async()=>{
 const engine=await createEngine(),r=await makeReplay(start);
 let fault;
 const l=new FlightLink(engine,{protocol,start,net:{}},{onState:()=>{},onError:e=>{fault=e}});
 const sample=()=>({aileron:.1,elevator:0,rudder:0,throttle:.65});
 l.advance(0,sample);l.advance(5000,sample);
 assert.equal(engine.frame,300);assert.ok(l.state.z<start.z-35);
 for(let i=0;i<300;i+=100)enqueue(r,i+1,l.rows.slice(i,i+100),5000);
 let batch;
 while(r.applied<300){batch=consume(r,10000);r.applied+=batch.count}
 assert.deepEqual(batch.state,l.state);
 l.receive(200,1,{net:{ack:300,frame:300},state:batch.state});
 assert.equal(l.rows.length,0);assert.equal(fault,undefined);
 l.receive(200,2,{net:{ack:300,frame:300},state:{...batch.state,y:100}});
 assert.ok(fault);assert.equal(l.closed,true);
});

test('a predicted contact pins the display across latency without changing replay, and releases on disagreement',async()=>{
 const engine=await createEngine(),sample=()=>({aileron:0,elevator:0,rudder:0,throttle:.65});
 const l=new FlightLink(engine,{protocol,start,net:{}},{onState(){},onError:assert.fail,
  sweep:(a,b)=>engine.frame===3?{state:a}:null});
 l.advance(0,sample);
 const frozen=l.advance(100,sample);
 assert.equal(frozen,l.poses.get(2));
 assert.equal(l.advance(400,sample),frozen);
 assert.equal(l.rows.length,24);
 l.receive(200,1,{net:{ack:24,frame:2},state:l.poses.get(2)});
 assert.equal(l.advance(410,sample),frozen);
 l.receive(200,2,{net:{ack:24,frame:4},state:l.poses.get(4)});
 assert.equal(l.advance(420,sample),l.state);
 assert.notEqual(l.state,frozen);
});
