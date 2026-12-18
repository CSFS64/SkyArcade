import {rate,pack,maxBatch,history,protocol} from './engine.mjs';

// Flight time and the command journal are independent of the socket lifecycle.
export class FlightLink {
 constructor(engine,launch,{token,world,post,onState,onError,sweep}){
  if(launch.protocol!==protocol||!launch.start)throw Error('飞行版本不一致，请刷新页面');
  this.engine=engine;
  this.identity={flightNetScope:launch.net.scope,flightNetId:launch.net.id};
  this.state=engine.begin(launch.start);
  this.token=token;this.world=world;this.post=post;
  this.sweep=sweep;this.impact=null;this.onState=onState;this.onError=onError;
  this.rows=[];this.poses=new Map();this.poses.set(0,this.state);
  this.ack=0;this.sent=0;this.checked=0;this.seq=0;this.reply=0;
  this.pending=0;this.retryAt=0;this.closed=false;
  this.lastReply=performance.now();
 }
 advance(now,sample){
  if(this.closed)return;
  this.startTime??=now;
  const due=Math.floor((now-this.startTime)*rate/1000);
  if(due-this.ack>history||due-this.checked>history+rate){
   this.fail({message:'网络同步超时，本次飞行已结束。'});return;
  }
  while(this.engine.frame<due){
   const row=pack(sample(1/rate));
   const from=this.state;
   this.state=this.engine.advance(row);
   // Pin only the displayed pose. Keep replay and the input journal untouched.
   if(this.sweep&&!this.impact){
    const hit=this.sweep(from,this.state);
    if(hit)this.impact={frame:this.engine.frame,state:hit.state};
   }
   this.rows.push(row);this.poses.set(this.engine.frame,this.state);
  }
  return this.impact?.state??this.state;
 }
 connect(now){
  this.retryAt=now+4000;
  const url=new URL('/api/civilian/live',location.href);
  url.protocol=url.protocol==='https:'?'wss:':'ws:';
  const socket=this.socket=new WebSocket(url);
  this.openedAt=now;
  socket.onopen=()=>{this.sent=this.ack;this.authorized=false;this.window=[]};
  socket.onerror=()=>{if(this.socket===socket)this.retryAt=performance.now()+1500};
  socket.onclose=()=>{if(this.socket===socket)this.socket=null};
  socket.onmessage=e=>{
   if(this.socket!==socket||this.closed)return;
   try{
    const {status,seq,data}=JSON.parse(e.data);
    this.receive(status,seq,data);
   }catch{socket.close()}
  };
 }
 send(extras){
  if(this.closed||!this.rows.length)return;
  const now=performance.now();
  if(this.socket&&now-Math.max(this.lastWS??0,this.openedAt)>(this.socket.readyState===0?12000:5000)){
   this.socket.close();this.socket=null;this.retryAt=now+1500;
  }
  if(!this.socket&&now>=this.retryAt){try{this.connect(now)}catch{this.socket=null}}
  const ws=this.socket?.readyState===1?this.socket:null;
  // Bound application-level backlog even when the OS still accepts writes.
  if(ws?(ws.bufferedAmount>16384||this.window.length>=3):this.pending>=2)return;
  const first=(ws?Math.max(this.sent,this.ack):this.ack)+1;
  const rows=this.rows.slice(first-this.ack-1,first-this.ack-1+maxBatch);
  if(!rows.length)return;
  const inputSeq=++this.seq;
  const body={protocol,world:this.world,...this.identity,inputSeq,first,rows,...extras};
  if(ws){
   if(!this.authorized)body.token=this.token;
   this.window.push(inputSeq);ws.send(JSON.stringify(body));this.authorized=true;this.sent=first+rows.length-1;
  }else{
   this.pending++;
   this.post(body).then(data=>this.receive(200,inputSeq,data,false),
    err=>{if(err.status&&err.status<500)this.receive(err.status,inputSeq,err,false)})
    .finally(()=>this.pending--);
  }
 }
 receive(status,seq,data,ws=true){
  if(ws&&this.window)this.window=this.window.filter(n=>n>seq);
  if(this.closed||seq<=this.reply)return;
  if(status!==200){this.fail({...data,status,message:data.message||data.error});return}
  this.reply=seq;this.lastReply=performance.now();if(ws)this.lastWS=this.lastReply;
  const {ack,frame}=data.net;
  if(!Number.isInteger(ack)||ack<this.ack||ack>this.engine.frame||frame<this.checked||frame>ack)return;
  this.rows.splice(0,ack-this.ack);this.ack=ack;
  const pose=this.poses.get(frame);
  if(!pose||['x','y','z','pitch','bank','heading'].some(k=>!Number.isFinite(data.state?.[k])||Math.abs(pose[k]-data.state[k])>1e-5)){
   this.fail({message:'飞行轨迹校验不一致，请重新起飞。'});return;
  }
  while(this.checked<frame)this.poses.delete(this.checked++);
  if(this.impact&&frame>=this.impact.frame)this.impact=null;
  this.onState(data,ws);
 }
 fail(error){if(!this.closed){this.close();this.onError(error)}}
 close(){this.closed=true;this.socket?.close();this.socket=null;this.poses.clear();this.rows.length=0}
}
