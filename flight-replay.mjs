import {WebSocketServer} from 'ws';
import {createEngine,protocol,valid,maxBatch,history,rate} from './public/fdm/engine.mjs';

export async function makeReplay(start){
 const engine=await createEngine();
 return {start,engine,state:engine.begin(start),applied:0,received:0,queue:[],origin:null};
}

// Only accept the unseen tail. Never consume a gap, overwrite committed input,
// or let a burst of buffered commands advance the world ahead of wall time.
export function enqueue(r,first,rows,now){
 if(!Number.isSafeInteger(first)||first<1||!Array.isArray(rows)||rows.length<1||
    rows.length>maxBatch||!rows.every(valid))return false;
 if(first>r.received+1)return true; // ack the gap so the sender can retransmit
 const fresh=rows.slice(r.received+1-first);
 if(!fresh.length)return true;
 if(r.origin===null)r.origin=now-Math.min(9,fresh.length)*1000/rate;
 const last=r.received+fresh.length;
 if(last-r.applied>history||last>Math.floor((now-r.origin)*rate/1000)+history)return false;
 r.queue.push(...fresh);r.received=last;
 return true;
}
export function consume(r,now){
 const due=Math.floor((now-r.origin)*rate/1000)-r.applied;
 const n=Math.min(3,due,r.queue.length);
 if(n<=0)return null;
 let state;
 for(let i=0;i<n;i++)state=r.engine.advance(r.queue.shift());
 return {state,weather:r.engine.weather,count:n};
}
export function attachFlightSocket(server,exchange){
 const sockets=new WebSocketServer({noServer:true,maxPayload:8192,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{
  if(req.url!=='/api/civilian/live'||!['https://'+req.headers.host,'http://'+req.headers.host].includes(req.headers.origin)){
   socket.destroy();return;
  }
  sockets.handleUpgrade(req,socket,head,ws=>{
   let token=null,last=performance.now(),budget=40;
   ws.on('error',()=>ws.terminate());
   ws.on('message',(bytes,binary)=>{
    try{
     const now=performance.now();
     budget=Math.min(40,budget+(now-last)*.04);last=now;
     if(binary||--budget<0||ws.bufferedAmount>262144)return ws.close(1008);
     const b=JSON.parse(bytes.toString());
     if(!token&&typeof b.token==='string')token=b.token;
     if(!token||b.protocol!==protocol)return ws.close(1008);
     const [status,data]=exchange(token,b,now);
     ws.send(JSON.stringify({status,seq:b.inputSeq,data}));
     if(status!==200)ws.close();
    }catch{ws.close(1007)}
   });
   const idle=setInterval(()=>{if(performance.now()-last>15000)ws.terminate()},5000);
   ws.once('close',()=>clearInterval(idle));
  });
 });
 const disconnect=()=>{for(const ws of sockets.clients)ws.terminate();};
 const close=()=>{disconnect();sockets.close();};
 close.disconnect=disconnect;
 return close;
}
