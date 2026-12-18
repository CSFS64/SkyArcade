// Run against an isolated server by default. Each pilot has a separate guest session.
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {createEngine,protocol} from '../public/fdm/engine.mjs';
import {FlightLink} from '../public/fdm/link.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const base=new URL(process.argv[2]||'http://127.0.0.1:25181');
globalThis.location=base;
globalThis.WebSocket=class extends WebSocket{
 constructor(url){super(url,{origin:base.origin});this.on('error',e=>console.warn('Socket:',e.message))}
};
async function api(token,path,body){
 const r=await fetch(new URL('/api/'+path,base),{method:body?'POST':'GET',signal:AbortSignal.timeout(15000),
 headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
 body:body?JSON.stringify(body):undefined});
 const data=await r.json();
 if(!r.ok)throw Object.assign(Error(path+' '+r.status+' '+data.error),{status:r.status,reason:data.reason});
 return data;
}
const {world}=await api(null,'health');
const pilots=await Promise.all(['A','B'].map(async name=>{
 const {token,player}=await api(null,'join',{name:'QA-'+name,prepare:true});
 return {id:player.id,call:(path,body)=>api(token,path,body),token,name,seen:0,ws:0,http:0,extras:{},bytes:0,lag:[],positions:new Set(),engine:await createEngine()};
}));
const [a,b]=pilots;
try{
 const {team}=await a.call('team',{action:'create'});
 await b.call('team',{action:'join',code:team.code});
 await a.call('team',{action:'spawn',mode:'manual',x:world.spawn.x,z:world.spawn.z});
 await b.call('team',{action:'spawn',mode:'follow'});
 await Promise.all(pilots.map(async p=>{
  const launch=await p.call('civilian/begin',{mode:'team',protocol,flightNetVersion:1,flightNetScope:crypto.randomUUID().replaceAll('-',''),hold:true});
  p.link=new FlightLink(p.engine,launch,{token:p.token,world:world.revision,
   post:body=>p.call('civilian/step',body),
   onState:(data,ws)=>{
    p[ws?'ws':'http']++;
    p.bytes+=JSON.stringify(data).length;p.lag.push(p.engine.frame-data.net.frame);
    p.extras={ambientSeq:data.ambient?.seq??p.extras.ambientSeq,damageSeq:data.damageSeq,crashSeq:data.crashSeq};
    const other=data.peers.find(v=>v.id===(p===a?b:a).id);
    if(other){p.seen++;p.positions.add(other.z)}
   },onError:e=>{p.fault=e.message}});
 }));
 const t=performance.now();let dropped=false;
 for(let i=0;performance.now()-t<17000;i++){
  const now=performance.now(),s=(now-t)/1000;
  for(const p of pilots){
   const l=p.link;
   if(p.fault)throw Error(p.name+' '+p.fault);
   l.advance(now,()=>({aileron:(p===a?.08:.06)+.1*Math.sin(s*2),elevator:.01*Math.cos(s*3),rudder:0,throttle:s<4?.65:.56}));
   if(p===a&&s>=3&&s<5){
    if(!dropped){l.socket?.terminate();dropped=true;p.before=l.engine.frame}
    continue;
   }
   if(p===a&&s>=5&&!p.gap)p.gap=l.engine.frame-p.before;
   if(i%3===0)l.send(p.extras);
  }
  await delay(16);
 }
 for(const p of pilots){
  const l=p.link;
  console.log(JSON.stringify({pilot:p.name,bytes:p.bytes,medianLagMs:Math.round(p.lag.sort((x,y)=>x-y)[Math.floor(p.lag.length/2)]*1000/60),ws:p.ws,http:p.http,peerPositions:p.positions.size,local:l.engine.frame,confirmed:l.checked,offlineFrames:p.gap,error:p.fault}));
  assert.ok(!p.fault&&p.ws>10&&p.positions.size>10&&l.checked>480);
 }
 assert.ok(a.gap>=115);
}finally{
 for(const p of pilots.reverse()){
  p.link?.close();
  if(p.link)await p.call('civilian/exit',p.link.identity).catch(e=>console.warn(e.message));
  await p.call('team',{action:'leave'}).catch(e=>console.warn(e.message));
 }
}
