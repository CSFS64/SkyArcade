import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FlightLink} from '../public/fdm/link.mjs';
import {protocol} from '../public/fdm/engine.mjs';

test('weak network preserves the sortie, then reports permanent loss',()=>{
 let t=0,seq=0,server=0;
 const clock=globalThis.performance,errors=[];
 Object.defineProperty(globalThis,'performance',{configurable:true,writable:true,value:{now:()=>t}});
 try{
  const pose=x=>({x,y:0,z:0,pitch:0,bank:0,heading:0});
  const e={frame:0,begin:()=>pose(0),advance(){return pose(++this.frame)}};
  const controls={aileron:0,elevator:0,rudder:0,throttle:.5};
  const link=new FlightLink(e,{protocol,start:{},net:{id:'original',scope:'scope'}},{onError:x=>errors.push(x),onState:()=>{}});
  function until(end,delay){
   const q=[];
   for(;t<end;t+=25){
    link.advance(t,()=>controls);
    if(delay!==undefined&&!link.closed)q.push([t+delay,e.frame,++seq]);
    while(q[0]?.[0]<=t){
     const [,frame,id]=q.shift();server=Math.max(server,frame);
     link.receive(200,id,{net:{ack:server,frame:server},state:pose(server)},false);
    }
   }
  }
  until(15000,1600);assert.equal(link.closed,false);
  const before=server;
  until(36000);assert.equal(link.closed,false);assert.ok(e.frame-server<=180);
  until(41000,1700);assert.equal(link.closed,false);assert.ok(server>before+100);
  assert.equal(link.identity.flightNetId,'original');
  until(90000);assert.equal(link.closed,true);assert.equal(errors.length,1);
  assert.match(errors[0].message,/同步未能恢复/);
 }finally{
  Object.defineProperty(globalThis,'performance',{configurable:true,writable:true,value:clock});
 }
});

test('an authoritative end is not retried',()=>{
 const errors=[];
 const engine={begin:()=>({})};
 const link=new FlightLink(engine,{protocol,start:{},net:{}},{onError:e=>errors.push(e),onState:()=>{}});
 link.receive(409,1,{error:'flight ended',reason:'crash'},false);
 assert.equal(link.closed,true);
 assert.equal(errors[0].reason,'crash');
});