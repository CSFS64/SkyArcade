// Optional local video presentation effects; the only inputs are rendered pixels and user settings.
import {createLinkModel,estimateShift,FROZEN,MB} from './link-artifacts.mjs';
export const defaults=Object.freeze({enabled:true,linkMode:'fixed',autoResolution:false,maxWidth:0,maxHeight:0,bitrate:4,delay:60,freeze:3,blocks:40,blackout:0,vary:false,glitch:0,trail:0,burst:1500,heal:40});
const bounded=(n,min,max,fallback)=>Number.isFinite(Number(n))?Math.min(max,Math.max(min,Number(n))):fallback;
export function normalizeVideoSettings(s={}){
 if(!s||typeof s!=='object')s={};
 const linkMode=s.linkMode==='dynamic'?'dynamic':s.linkMode==='off'?'off':'fixed';
 return {enabled:s.enabled!==false&&linkMode!=='off',linkMode,autoResolution:s.autoResolution===true,maxWidth:Math.round(bounded(s.maxWidth,0,7680,0)),maxHeight:Math.round(bounded(s.maxHeight,0,4320,0)),bitrate:bounded(s.bitrate,.25,12,4),delay:bounded(s.delay,0,400,60),freeze:bounded(s.freeze,0,100,3),blocks:bounded(s.blocks,0,100,40),blackout:bounded(s.blackout,0,100,0),vary:s.vary===true,glitch:bounded(s.glitch,0,100,0),trail:bounded(s.trail,0,.35,0),burst:bounded(s.burst,200,4000,1500),heal:bounded(s.heal,0,100,40)};
}
// Generic artistic image grading; optional brightness balance reads only displayed pixels.
export const gradeDefaults=Object.freeze({enabled:true,exposure:0,contrast:1.03,saturation:.97,warmth:0,vignette:.035,grain:0,sharpness:0,softness:0,colorShift:0,autoBalance:false});
export function normalizeGrade(s={}){
 if(!s||typeof s!=='object')s={};
 return {enabled:s.enabled!==false,exposure:bounded(s.exposure,-1,1,0),contrast:bounded(s.contrast,.8,1.2,1.03),saturation:bounded(s.saturation,.5,1.5,.97),warmth:bounded(s.warmth,-1,1,0),vignette:bounded(s.vignette,0,.25,.035),grain:bounded(s.grain,0,1,0),sharpness:bounded(s.sharpness,0,.6,0),softness:bounded(s.softness,0,.5,0),colorShift:bounded(s.colorShift,0,1,0),autoBalance:s.autoBalance===true};
}
// A generic artistic brightness equalizer, not a physical camera/sensor model.
export function nextBalance(current,mean){
 if(!Number.isFinite(mean))return current;
 const error=Math.log2(.43/Math.max(.05,mean));
 return bounded(current+(Math.abs(error)<.09?0:Math.max(-.18,Math.min(.18,error*.2))),-.65,.65,0);
}
export function makeImageBalance(source){
 const sample=document.createElement('canvas');sample.width=16;sample.height=9;
 const ctx=sample.getContext('2d',{willReadFrequently:true});
 let correction=0,last=-Infinity,failed=false;
 return {
  settings(s){return {...s,exposure:s.exposure+(s.enabled&&s.autoBalance&&!failed?correction:0)}},
  sample(s,now){
   if(!s.enabled||!s.autoBalance){correction=0;return}
   if(failed||!ctx||now-last<750)return;
   last=now;try{
    ctx.drawImage(source,0,0,16,9);
    const pixels=ctx.getImageData(0,0,16,9).data;let sum=0;
    for(let i=0;i<pixels.length;i+=4)sum+=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255;
    correction=nextBalance(correction,sum/(16*9));
   }catch{failed=true;correction=0}
  }
 };
}
// Host-provided presentation preferences, independent of simulation inputs.
export function normalizePresentation(value){
 const v=value&&typeof value==='object'?value:{};
 return {video:{...normalizeVideoSettings(v.video),blackout:0,glitch:0},grade:normalizeGrade(v.grade)};
}
// Read-only telemetry formatting; no changes to the simulation or encoder.
export function formatStationDistance(position,station){
 if(!station||!position||![position.x,position.y,position.z,station.x,station.y,station.z].every(Number.isFinite))return '地面站距离 —';
 const dx=position.x-station.x,dz=position.z-station.z,dy=position.y-station.y;
 const fmt=m=>m>=1000?(m/1000).toFixed(2)+' km':Math.round(m)+' m';
 return '地面站距离 '+fmt(Math.hypot(dx,dy,dz))+' · 水平 '+fmt(Math.hypot(dx,dz));
}
export function formatFlightDistance(position,station){
 if(!station||!position||![position.x,position.y,position.z,station.x,station.y,station.z].every(Number.isFinite))return '—';
 const d=Math.hypot(position.x-station.x,position.y-station.y,position.z-station.z);
 return d>=1000?(d/1000).toFixed(2)+' km':Math.round(d)+' m';
}
export function linkQualityDisplay(s,ended=false){
 const q=ended?0:s.mode==='avc'&&Number.isFinite(s.gameQuality)?Math.max(0,Math.min(100,Math.round(s.gameQuality*100))):null;
 return {text:q===null?'LQ —':'LQ '+q+'%',bars:q===null||q===0?0:q>=85?5:q>=65?4:q>=45?3:q>=20?2:1};
}
export function formatSignalTelemetry(s){
 if(!s.enabled||s.linkMode==='off')return '模拟信号：关闭 · 原始画面';
 if(s.mode==='raw')return '模拟信号：原始画面（处理不可用）';
 if(s.mode==='suspended')return '模拟信号：已暂停';
 if(s.mode==='starting')return '模拟信号：视频初始化中';
 const pct=v=>Number.isFinite(v)?Math.round(v)+'%':'—';
 const rate=v=>Number.isFinite(v)?v.toFixed(2):'—';
 const ms=v=>Number.isFinite(v)?Math.round(v)+' ms':'—';
 const q=s.gameQuality===null?'固定参数':pct(s.gameQuality*100);
 const grade=s.gameQuality===null?'':s.gameQuality>=.85?' 优秀':s.gameQuality>=.65?' 良好':s.gameQuality>=.45?' 一般':s.gameQuality>=.20?' 较差':' 极差';
 const state=s.frozen?'整帧冻结':s.bad?'突发损坏':s.damagedBlocks>0?'局部恢复':s.hasFrame?'正常更新':'等待画面';
 const codec=s.mode==='avc'?'AVC':'兼容预览（非真实编解码）';
 const actual=s.mode==='avc'?rate(s.measuredMbps):'不适用';
 const requested=s.mode==='avc'?rate(s.requestedMbps):'不适用';
 return [
  '模拟信号 '+q+grade+' · '+state,
  codec+' · 目标 '+rate(s.targetMbps)+' / 已请求 '+requested+' Mb/s',
  '实测码率 '+actual+(s.mode==='avc'?' Mb/s':'')+' · 视频 '+rate(s.fps)+' FPS',
  '目标延迟 '+ms(s.delay)+' · 当前帧龄 '+ms(s.frameAge),
  ...(s.codecWidth>0?['处理 '+s.codecWidth+'×'+s.codecHeight+' · 渲染 '+rate(s.renderFps)+' FPS','采集提交 '+ms(s.captureMs)+(s.mode==='avc'?' · 采集至解码 '+ms(s.decodeAge):''),(s.mode==='avc'?'解码后至显示 ':'位图就绪至显示 ')+ms(s.displayWaitMs)+' · 画面停留 '+ms(s.displayHold),'队列 '+s.queueDepth+' · 提交丢帧 '+s.mailboxDrops+' · 编解码丢帧 '+s.codecDrops]:[]),
  '损坏宏块 '+s.damagedBlocks+'/'+s.totalBlocks+' ('+pct(s.damagePercent)+')'+(s.frozen?' · 冻结剩余 '+ms(s.freezeRemaining):''),
  '损坏 '+s.blocks+' · 持续 '+ms(s.burst)+' · 恢复 '+s.heal+' · 冻结 '+s.freeze
 ].join('\n');
}
// Independent codec resolution; preserve aspect ratio and never enlarge the source.
// The standard game client uses this fixed sampling and presentation profile.
export const VIDEO_BASELINE=Object.freeze({width:1280,height:720,fps:30});
export function fitVideoViewport(width,height){
 const w=Math.max(1,width),h=Math.max(1,height),scale=Math.min(w/VIDEO_BASELINE.width,h/VIDEO_BASELINE.height);
 const dw=VIDEO_BASELINE.width*scale,dh=VIDEO_BASELINE.height*scale;
 return {width:dw,height:dh,left:(w-dw)/2,top:(h-dh)/2};
}
export function videoDimensions(width,height,maxWidth=0,maxHeight=0){
 const w=Math.max(2,Math.floor(width/2)*2),h=Math.max(2,Math.floor(height/2)*2);
 const scale=Math.min(1,maxWidth>0?maxWidth/w:1,maxHeight>0?maxHeight/h:1);
 return {width:Math.max(2,Math.floor(w*scale/2)*2),height:Math.max(2,Math.floor(h*scale/2)*2)};
}
// Time spent deliberately withholding frames before the first capture is not
// encoder silence. A stalled main thread is not a codec timeout either.
export function codecWatchdogTime(now,previous,started,lastDecoded){
 if(previous===null)return {started:now,lastDecoded:now};
 const gap=now-previous,excluded=gap>250?gap-33:0;
 return {started:started+excluded,lastDecoded:lastDecoded+excluded};
}
export function makeVideoPreview(source,display,renderFps=30){
 const ctx=display.getContext('2d',{alpha:false});
 const stage=document.createElement('canvas'),stageCtx=stage.getContext('2d',{alpha:false});
const prev=document.createElement('canvas'),prevCtx=prev.getContext('2d',{alpha:false}),thumbCanvas=document.createElement('canvas'),thumbCtx=thumbCanvas.getContext('2d',{willReadFrequently:true}),TW=96,TH=54;thumbCanvas.width=TW;thumbCanvas.height=TH;
 let baseSettings=normalizePresentation().video,settings=baseSettings,gameQuality=null,lastSentRate=0,lastRateSent=0,suspended=false,worker=null,generation=0,mode='raw',w=0,h=0,codecW=0,codecH=0,localProfile=null,waiting=0,lastDecoded=0,lastRate=0,started=0,bitrate=0,bytes=0,rateStart=performance.now(),measured=0,freezeUntil=0,blackUntil=0,link=null,dip=1,quality=1,prevThumb=null,lastEffect=0,hasFrame=false,queue=[],fallbackPending=false;
 let receivingStopped=false,drainDue=-Infinity,drainRemaining=0,codecDrained=false,acceptDrain=false,drainDeadline=0,freezeFrom=Infinity;
 let lastDisplayedT=null,lastDisplayedAt=null,visibleDamaged=0,linkBad=false,rateSampled=false,presentSerial=0,lastFailure=null;const failureHistory=[];
 let captureSum=0,captureCount=0,displayWaitSum=0,mailboxDrops=0,codecDrops=0;
 let presented=0,discarded=0,ageSum=0,decodeAgeSum=0,decoded=0,statsStart=performance.now(),stats={fps:0,age:0,decodeAge:0,discarded:0};
 let encodeSum=0,decodeSum=0,encoded=0,decodeTimed=0,workerDrops=0,previousPresent=0,intervalSum=0,intervals=0,glitchUntil=0,strips=[];
 function clearQueue(){for(const e of queue)e.frame.close();queue=[]}
 function reset(){
  receivingStopped=false;drainDue=-Infinity;drainRemaining=0;codecDrained=false;acceptDrain=false;drainDeadline=0;freezeFrom=Infinity;lastDisplayedT=lastDisplayedAt=null;visibleDamaged=0;linkBad=false;rateSampled=false;
  captureSum=captureCount=displayWaitSum=mailboxDrops=codecDrops=0;
  presented=discarded=ageSum=decodeAgeSum=decoded=encodeSum=decodeSum=encoded=decodeTimed=workerDrops=intervalSum=intervals=0;
  statsStart=performance.now();stats={fps:0,age:0,decodeAge:0,discarded:0};
  generation++;worker?.terminate();worker=null;clearQueue();waiting=0;fallbackPending=false;lastDecoded=0;started=performance.now();lastRate=started;bytes=0;measured=0;rateStart=started;freezeUntil=blackUntil=glitchUntil=0;strips=[];dip=1;quality=1;prevThumb=null;link=w&&h?createLinkModel(w,h):null;previousPresent=0;hasFrame=false;display.hidden=true;
  if(suspended){mode='suspended';return}
  if(!settings.enabled||!ctx||!stageCtx){mode='raw';return}
  captureSeenAt=null;lastFrameStamp=-1;mode='starting';bitrate=Math.round(settings.bitrate*1e6);lastSentRate=bitrate;lastRateSent=started;
  if(localProfile?.forceApprox){fallback('Compatible preview requested');return}
  try{
   if(!globalThis.VideoFrame||!globalThis.Worker||!globalThis.isSecureContext)throw Error('WebCodecs unavailable');
   const g=generation;worker=new Worker('/video-codec-worker.mjs',{type:'module'});
   worker.onerror=e=>{if(g===generation){if(receivingStopped)finishCodecDrain();else fallback(e.message||'Video worker error')}};
   worker.onmessage=({data:m})=>{
    if(m.generation!==generation){m.frame?.close();return}
    if(m.type==='ready'){mode='avc';lastDecoded=performance.now()}
    else if(m.type==='error'){if(receivingStopped)finishCodecDrain();else fallback(m.message||'Codec worker error');}
    else if(m.type==='drained'){if(receivingStopped)finishCodecDrain();}
    else if(m.type==='ack')waiting=Math.max(0,waiting-1);
    else if(m.type==='bytes'){bytes+=m.bytes;if(Number.isFinite(m.ms)){encoded++;encodeSum+=m.ms}}
    else if(m.type==='dropped'){workerDrops++;codecDrops++;}
    else if(m.type==='decoded'){if(Number.isFinite(m.ms)){decodeTimed++;decodeSum+=m.ms}lastDecoded=performance.now();decoded++;decodeAgeSum+=Math.max(0,lastDecoded-m.frame.timestamp/1000);enqueue(m.frame,m.frame.timestamp/1000)}
   };
   worker.postMessage({type:'init',generation:g,width:codecW,height:codecH,bitrate,fps:renderFps});
  }catch(e){fallback(e.message||String(e))}
 }
 function fallback(reason='Unknown video error'){
  lastFailure={reason,at:Math.round(performance.now()),mode,generation};failureHistory.push(lastFailure);if(failureHistory.length>12)failureHistory.shift();
  rateSampled=false;
  generation++;worker?.terminate();worker=null;clearQueue();waiting=0;fallbackPending=false;mode=localProfile?.requireAvc?'failed':'approx';lastDecoded=0;lastRate=performance.now();bytes=0;measured=0;
  if(mode==='failed'){hasFrame=false;display.hidden=true;}
 }
 function enqueue(frame,t){
  if(!settings.enabled||(receivingStopped&&!acceptDrain)||performance.now()<freezeUntil||(t>=freezeFrom&&t<freezeUntil)||(lastDisplayedT!==null&&t<=lastDisplayedT)){frame.close();return}
  queue.push({frame,t,readyAt:performance.now()});queue.sort((a,b)=>a.t-b.t);
  const limit=Math.min(32,Math.ceil(settings.delay*renderFps/1000)+5);
  while(!receivingStopped&&drainRemaining===0&&queue.length>limit){queue.shift().frame.close();discarded++}
 }
 function resize(){
  const fixed=localProfile?.fixedBaseline===true;
  const {width:nw,height:nh}=fixed?VIDEO_BASELINE:videoDimensions(source.width,source.height);
  const host=videoDimensions(nw,nh,settings.maxWidth,settings.maxHeight);
  const {width:cw,height:ch}=fixed?VIDEO_BASELINE:localProfile&&settings.autoResolution?videoDimensions(host.width,host.height,localProfile.width,localProfile.height):host;
  if(nw===w&&nh===h&&cw===codecW&&ch===codecH)return false;
  if(nw!==w||nh!==h){w=nw;h=nh;display.width=w;display.height=h;prev.width=w;prev.height=h;}
  codecW=cw;codecH=ch;reset();return true;
 }
 function configure(s){const next=normalizePresentation({video:s}).video;if(JSON.stringify(next)===JSON.stringify(baseSettings))return;baseSettings=next;settings=next;gameQuality=null;if(w&&h&&!resize())reset()}
 function setLocalProfile(profile){localProfile=profile;if(w&&h&&!resize())reset()}
 function updateQuality(p){if(baseSettings.linkMode!=='dynamic'||!p)return;gameQuality=p.quality;settings={...baseSettings,...Object.fromEntries(['bitrate','delay','freeze','blocks','burst','heal'].map(k=>[k,p[k]]))};}
 function resetQuality(){settings=baseSettings;gameQuality=null;}
 function suspend(){if(suspended)return;suspended=true;reset()}
 function resume(){if(!suspended)return;suspended=false;if(w&&h)reset()}
 // Effective encoder target = slow wander (vary) x link dip. Sent only on link state changes: a re-configure forces a keyframe in the worker.
 function sendRate(now){
  if(mode!=='avc'||receivingStopped)return;
  const target=Math.max(250000,Math.round(bitrate*dip));
  if(target===lastSentRate)return;
  if(settings.linkMode==='dynamic'&&(now-lastRateSent<1000||Math.abs(target-lastSentRate)<Math.max(50000,lastSentRate*.10)))return;
  lastRateSent=now;lastSentRate=target;worker?.postMessage({type:'rate',generation,bitrate:target});
 }
 function thumb(frame){
  thumbCtx.drawImage(frame,0,0,TW,TH);const d=thumbCtx.getImageData(0,0,TW,TH).data,g=new Uint8Array(TW*TH);
  for(let i=0,j=0;i<d.length;i+=4,j++)g[j]=(d[i]*77+d[i+1]*150+d[i+2]*29)>>8;
  return g;
 }
 // Repaint damaged macroblock runs over the freshly drawn picture. `prev` holds the picture shown one frame ago.
 function paintDamage(frame,runs){
  let dx=0,dy=0;
  const cur=thumb(frame);
  if(prevThumb&&runs.some(r=>r.mode!==FROZEN)){const s=estimateShift(prevThumb,cur,TW,TH,4);dx=s.dx*w/TW;dy=s.dy*h/TH}
  prevThumb=cur;
  const kx=(frame.displayWidth||frame.width)/w,ky=(frame.displayHeight||frame.height)/h;
  for(const r of runs){
   // Lost blocks: the decoder repeats the old picture.
   if(r.mode===FROZEN){ctx.drawImage(prev,r.x,r.y,r.w,r.h,r.x,r.y,r.w,r.h);continue}
   // Stale blocks: old picture moved by the current scene motion, with a little new detail leaking in.
   const sx=Math.min(w-r.w,Math.max(0,r.x-dx)),sy=Math.min(h-r.h,Math.max(0,r.y-dy));
   ctx.drawImage(prev,sx,sy,r.w,r.h,r.x,r.y,r.w,r.h);
   ctx.globalAlpha=r.leak;ctx.drawImage(frame,r.x*kx,r.y*ky,r.w*kx,r.h*ky,r.x,r.y,r.w,r.h);ctx.globalAlpha=1;
  }
 }
 let captureSeenAt=null,lastFrameStamp=-1;
 function capture(now,terminal=false){
  if(suspended||receivingStopped||!settings.enabled||!ctx||!stageCtx)return;
  resize();
  if(!terminal&&now<freezeUntil){captureSeenAt=null;return;}
  // A frozen main thread (shader compile, large uploads) is not a codec failure: the time the page was
   // stalled does not count towards the start-up and decoder-silence watchdogs.
   const clock=codecWatchdogTime(now,captureSeenAt,started,lastDecoded);captureSeenAt=now;started=clock.started;lastDecoded=clock.lastDecoded;
   if(mode==='starting'){if(now-started>5000)fallback('AVC initialization timeout (active capture)');return}
  if(!terminal&&mode==='avc'&&now-lastDecoded>3500){fallback('AVC decoder silence timeout (active capture)')}
  if(!terminal&&settings.linkMode==='dynamic'){
   bitrate=Math.round(settings.bitrate*1e6*(settings.vary ? .65+.35*(.5+.5*Math.sin(now/12000)):1));sendRate(now);
  }else if(!terminal&&settings.vary&&now-lastRate>=8000){
   lastRate=now;bitrate=Math.round(settings.bitrate*1e6*(.65+.35*(.5+.5*Math.sin(now/12000))));sendRate(now);
  }
  if(mode==='avc'){
   if(!terminal&&waiting>=2){discarded++;mailboxDrops++;return}
   let frame;
   const t=performance.now(),stamp=lastFrameStamp=Math.max(lastFrameStamp+1,Math.round(t*1000));
   try{
    if(source.width!==codecW||source.height!==codecH){
     if(stage.width!==codecW||stage.height!==codecH){stage.width=codecW;stage.height=codecH;}
     stageCtx.drawImage(source,0,0,codecW,codecH);frame=new VideoFrame(stage,{timestamp:stamp});
    }else frame=new VideoFrame(source,{timestamp:stamp});
    worker.postMessage({type:'frame',generation,frame,terminal},[frame]);waiting++;captureCount++;captureSum+=performance.now()-t;
   }catch(e){frame?.close();if(!terminal)fallback(e.message||String(e));else{lastFailure={reason:e.message||String(e),at:Math.round(performance.now()),mode,generation};failureHistory.push(lastFailure);}}
  }else if(mode==='approx'&&!fallbackPending){
   // Clearly labelled fallback: downsample pixels, not a software H.264 encoder.
   const scale=Math.min(1,Math.max(.22,Math.sqrt((bitrate||settings.bitrate*1e6)*quality/6e6)));
   const t=performance.now(),sw=Math.max(2,Math.round(codecW*scale)),sh=Math.max(2,Math.round(codecH*scale));
   if(stage.width!==sw||stage.height!==sh){stage.width=sw;stage.height=sh}
   stageCtx.drawImage(source,0,0,sw,sh);const g=generation;fallbackPending=true;
   createImageBitmap(stage).then(frame=>{if(g!==generation){frame.close();return}enqueue(frame,t)}).catch(()=>{if(g===generation){mode='raw';display.hidden=true}}).finally(()=>{if(g===generation)fallbackPending=false});
   captureCount++;captureSum+=performance.now()-t;
  }
 }
 function present(now){
  now=performance.now();
  if(now-statsStart>=1000){stats={fps:presented*1000/(now-statsStart),age:presented?ageSum/presented:0,decodeAge:decoded?decodeAgeSum/decoded:0,decodedCount:decoded,discarded,workerDrops,encodeMs:encoded?encodeSum/encoded:0,decodeMs:decodeTimed?decodeSum/decodeTimed:0,intervalMs:intervals?intervalSum/intervals:0,captureMs:captureCount?captureSum/captureCount:null,displayWaitMs:presented?displayWaitSum/presented:null,mailboxDrops,codecDrops};captureSum=captureCount=displayWaitSum=mailboxDrops=codecDrops=0;presented=discarded=ageSum=decoded=decodeAgeSum=encodeSum=decodeSum=encoded=decodeTimed=workerDrops=intervalSum=intervals=0;statsStart=now}
  if(suspended||!settings.enabled||!ctx||mode==='raw'||mode==='starting'||mode==='failed')return;
  if(now-rateStart>=1000){measured=bytes*8/(now-rateStart)/1000;rateSampled=true;bytes=0;rateStart=now}
  if(!receivingStopped&&now>=freezeUntil&&now-lastEffect>=500){
   lastEffect=now;
   if(Math.random()<settings.freeze/200){freezeFrom=now;freezeUntil=now+180+Math.random()*420+(settings.linkMode==='dynamic'?settings.freeze/100*settings.burst*.4:0);drainRemaining=queue.length;drainDue=-Infinity;}
   if(Math.random()<settings.blackout/400)blackUntil=now+200+Math.random()*400;
   if(settings.glitch>0&&Math.random()<settings.glitch/200){glitchUntil=now+120+Math.random()*180;strips=Array.from({length:3},()=>({y:Math.random(),dy:.025+Math.random()*.055,shift:(Math.random()-.5)*.06}))}
  }
  if(now<blackUntil){ctx.fillStyle='#101010';ctx.fillRect(0,0,w,h);display.hidden=false;hasFrame=false;lastDisplayedT=lastDisplayedAt=null;visibleDamaged=0;return}
  let next;
  // Stop arrivals, not playback: display each previously received frame in order.
  if(receivingStopped||now<freezeUntil||drainRemaining>0){
   if(queue.length&&queue[0].t+settings.delay<=now&&now>=drainDue){next=queue.shift();drainDue=now+1000/renderFps;drainRemaining=Math.max(0,drainRemaining-1);}
   if(!queue.length)drainRemaining=0;
  }else{
   while(queue.length&&queue[0].t+settings.delay<=now){if(next){next.frame.close();discarded++}next=queue.shift()}
  }
  if(!next)return;
  try{
   ctx.save();ctx.imageSmoothingEnabled=mode!=='approx';
   // Link damage: bursty slice loss -> frozen blocks -> stale blocks drifting until refreshed (see link-artifacts.mjs).
   const plan=link?link.step(now,settings):null;
   if(plan){linkBad=plan.bad;quality=plan.quality;if(plan.rate!==null){dip=plan.rate;sendRate(now)}}
   const damaged=!!plan&&hasFrame&&plan.runs.length>0;
   if(!damaged)prevThumb=null;else prevCtx.drawImage(display,0,0);
   // Artistic frame blending, independent of motion or any simulation state.
   if(hasFrame&&settings.trail>0)ctx.globalAlpha=1-settings.trail;
   ctx.drawImage(next.frame,0,0,w,h);ctx.globalAlpha=1;
   if(damaged)paintDamage(next.frame,plan.runs);
   visibleDamaged=damaged?link.damaged:0;
   ctx.restore();
   if(now<glitchUntil){
    // Decorative horizontal strip offsets; no alteration of compressed data.
    ctx.save();try{
     for(const s of strips){
      const fy=Math.floor(s.y*h),fh=Math.max(1,Math.min(h-fy,Math.round(s.dy*h))),shift=Math.round(s.shift*w);
      ctx.drawImage(display,0,fy,w,fh,shift,fy,w,fh);
      ctx.fillStyle='rgba(120,80,160,.10)';ctx.fillRect(0,fy,w,fh);
     }
    }finally{ctx.restore()}
   }
   const displayedAt=performance.now();
   display.hidden=false;hasFrame=true;lastDisplayedT=next.t;lastDisplayedAt=displayedAt;presentSerial++;presented++;ageSum+=Math.max(0,displayedAt-next.t);displayWaitSum+=Math.max(0,displayedAt-next.readyAt);
   if(previousPresent){intervalSum+=now-previousPresent;intervals++}previousPresent=now;
  }catch(e){try{ctx.restore()}catch{}if(!receivingStopped){display.hidden=true;hasFrame=false;lastDisplayedT=lastDisplayedAt=null;visibleDamaged=0;if(localProfile?.requireAvc)fallback(e.message||String(e))}}
  finally{next.frame.close()}
 }
 // A terminal capture is permitted only on a live receive link. An existing
 // outage cannot be retroactively repaired by rendering the collision pose.
 function canReceiveFinal(now=performance.now()){return !suspended&&!receivingStopped&&settings.enabled&&mode==='avc'&&!!worker&&now>=freezeUntil;}
 function finishCodecDrain(){codecDrained=true;acceptDrain=false;}
 function stopReceiving(){
  if(receivingStopped)return;
  const flush=canReceiveFinal();receivingStopped=true;drainRemaining=queue.length;drainDue=-Infinity;
  acceptDrain=flush;codecDrained=!flush;drainDeadline=performance.now()+3000;
  if(flush)try{worker.postMessage({type:'flush',generation});}catch{finishCodecDrain();}
 }
 function captureFinal(now=performance.now()){
  if(canReceiveFinal(now))capture(now,true);
  stopReceiving();
 }
 function drained(now=performance.now()){
  if(receivingStopped&&!codecDrained&&now>=drainDeadline)finishCodecDrain();
  return receivingStopped&&codecDrained&&queue.length===0;
 }
 function label(){if(!settings.enabled||mode==='raw')return '原始';if(mode==='avc')return 'AVC '+measured.toFixed(1)+' Mb/s';if(mode==='approx')return '画面效果';return '画面加载中…'}
 function signalStatus(now=performance.now()){
  const active=mode==='avc'||mode==='approx',totalBlocks=Math.ceil(w/MB)*Math.ceil(h/MB);
  return {enabled:settings.enabled,linkMode:baseSettings.linkMode,mode,gameQuality,presentSerial,lastFailure,failureHistory:failureHistory.slice(),codecWidth:codecW,codecHeight:codecH,captureMs:stats.captureMs,decodeAge:mode==='avc'&&stats.decodedCount>0?stats.decodeAge:null,displayWaitMs:stats.displayWaitMs,displayHold:active&&hasFrame&&lastDisplayedAt!==null?Math.max(0,now-lastDisplayedAt):null,mailboxDrops:stats.mailboxDrops??0,codecDrops:stats.codecDrops??0,queueDepth:queue.length,hasFrame:active&&hasFrame,bad:active&&linkBad,frozen:active&&hasFrame&&(receivingStopped?codecDrained:now<freezeUntil)&&queue.length===0,freezeRemaining:Math.max(0,freezeUntil-now),damagedBlocks:visibleDamaged,totalBlocks,damagePercent:totalBlocks?visibleDamaged/totalBlocks*100:0,targetMbps:mode==='avc'?Math.max(.25,bitrate*dip/1e6):settings.bitrate,requestedMbps:mode==='avc'?lastSentRate/1e6:null,measuredMbps:mode==='avc'&&rateSampled?measured:null,fps:stats.fps,delay:settings.delay,frameAge:active&&hasFrame&&lastDisplayedT!==null?Math.max(0,now-lastDisplayedT):null,blocks:settings.blocks,burst:settings.burst,heal:settings.heal,freeze:settings.freeze};
 }
 function dispose(){generation++;worker?.terminate();worker=null;clearQueue();display.hidden=true;mode='raw'}
 return {configure,setLocalProfile,updateQuality,resetQuality,suspend,resume,restart:()=>{if(w&&h)reset()},canReceiveFinal,captureFinal,stopReceiving,drained,capture,present,label,dispose,signalStatus,stats:()=>({...stats,mode,gameQuality,linkMode:baseSettings.linkMode})};
}
