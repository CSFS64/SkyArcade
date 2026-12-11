// Optional local video presentation effects; the only inputs are rendered pixels and user settings.
export const defaults=Object.freeze({enabled:true,bitrate:4,delay:60,freeze:3,blocks:8,blackout:0,vary:false});
const bounded=(n,min,max,fallback)=>Number.isFinite(Number(n))?Math.min(max,Math.max(min,Number(n))):fallback;
export function normalizeVideoSettings(s={}){
 if(!s||typeof s!=='object')s={};
 return {enabled:s.enabled!==false,bitrate:bounded(s.bitrate,.25,12,4),delay:bounded(s.delay,0,400,60),freeze:bounded(s.freeze,0,100,3),blocks:bounded(s.blocks,0,100,8),blackout:bounded(s.blackout,0,100,0),vary:s.vary===true};
}
// Independent, generic color-grading controls. No automatic sensing or flight inputs.
export const gradeDefaults=Object.freeze({enabled:true,exposure:0,contrast:1.03,saturation:.97,warmth:0,vignette:.035,grain:0,sharpness:0});
export function normalizeGrade(s={}){
 if(!s||typeof s!=='object')s={};
 return {enabled:s.enabled!==false,exposure:bounded(s.exposure,-1,1,0),contrast:bounded(s.contrast,.8,1.2,1.03),saturation:bounded(s.saturation,.5,1.5,.97),warmth:bounded(s.warmth,-1,1,0),vignette:bounded(s.vignette,0,.25,.035),grain:bounded(s.grain,0,1,0),sharpness:bounded(s.sharpness,0,.6,0)};
}
export function installGradeSettings(){
 const get=id=>document.getElementById(id),key='sky.grade.v1',dialog=get('gradeSettings'),fields=['exposure','contrast','saturation','warmth','vignette','grain','sharpness'];
 let s=normalizeGrade();try{s=normalizeGrade(JSON.parse(localStorage.getItem(key)||'{}'))}catch{}
 function fill(v){get('gradeEnabled').checked=v.enabled;for(const k of fields)get('grade_'+k).value=String(v[k])}
 get('openGradeMenu').onclick=()=>{fill(s);dialog.showModal()};
 get('gradeReset').onclick=()=>fill(gradeDefaults);
 get('gradeCancel').onclick=()=>dialog.close();
 get('gradeApply').onclick=()=>{const raw={enabled:get('gradeEnabled').checked};for(const k of fields)raw[k]=Number(get('grade_'+k).value);s=normalizeGrade(raw);try{localStorage.setItem(key,JSON.stringify(s))}catch{}dialog.close()};
 return {dialog,settings:()=>s};
}
export function makeVideoPreview(source,display,renderFps=30){
 const ctx=display.getContext('2d',{alpha:false});
 const stage=document.createElement('canvas'),stageCtx=stage.getContext('2d',{alpha:false});
 let settings=normalizeVideoSettings(),worker=null,generation=0,mode='raw',w=0,h=0,waiting=0,lastDecoded=0,lastRate=0,started=0,bitrate=0,bytes=0,rateStart=performance.now(),measured=0,freezeUntil=0,blackUntil=0,blockUntil=0,holes=[],lastEffect=0,hasFrame=false,queue=[],fallbackPending=false;
 let presented=0,discarded=0,ageSum=0,decodeAgeSum=0,decoded=0,statsStart=performance.now(),stats={fps:0,age:0,decodeAge:0,discarded:0};
 function clearQueue(){for(const e of queue)e.frame.close();queue=[]}
 function reset(){
  generation++;worker?.terminate();worker=null;clearQueue();waiting=0;fallbackPending=false;lastDecoded=0;started=performance.now();lastRate=started;bytes=0;measured=0;rateStart=started;freezeUntil=blackUntil=blockUntil=0;holes=[];hasFrame=false;display.hidden=true;
  if(!settings.enabled||!ctx||!stageCtx){mode='raw';return}
  mode='starting';bitrate=Math.round(settings.bitrate*1e6);
  try{
   if(!globalThis.VideoFrame||!globalThis.Worker||!globalThis.isSecureContext)throw Error('WebCodecs unavailable');
   const g=generation;worker=new Worker('/video-codec-worker.mjs',{type:'module'});
   worker.onerror=()=>{if(g===generation)fallback()};
   worker.onmessage=({data:m})=>{
    if(m.generation!==generation){m.frame?.close();return}
    if(m.type==='ready'){mode='avc';lastDecoded=performance.now()}
    else if(m.type==='error')fallback();
    else if(m.type==='ack')waiting=Math.max(0,waiting-1);
    else if(m.type==='bytes')bytes+=m.bytes;
    else if(m.type==='decoded'){lastDecoded=performance.now();decoded++;decodeAgeSum+=Math.max(0,lastDecoded-m.frame.timestamp/1000);enqueue(m.frame,m.frame.timestamp/1000)}
   };
   worker.postMessage({type:'init',generation:g,width:w,height:h,bitrate,fps:renderFps});
  }catch{fallback()}
 }
 function fallback(){
  generation++;worker?.terminate();worker=null;clearQueue();waiting=0;fallbackPending=false;mode='approx';lastDecoded=0;lastRate=performance.now();bytes=0;measured=0;
 }
 function enqueue(frame,t){
  if(!settings.enabled){frame.close();return}
  queue.push({frame,t});queue.sort((a,b)=>a.t-b.t);
  const limit=Math.min(18,Math.ceil(settings.delay*renderFps/1000)+5);
  while(queue.length>limit){queue.shift().frame.close();discarded++}
 }
 function resize(){
  const nw=Math.max(2,source.width-source.width%2),nh=Math.max(2,source.height-source.height%2);
  if(nw===w&&nh===h)return;
  w=nw;h=nh;display.width=w;display.height=h;reset();
 }
 function configure(s){settings=normalizeVideoSettings(s);if(w&&h)reset()}
 function capture(now){
  if(!settings.enabled||!ctx||!stageCtx)return;
  resize();
  if(mode==='starting'){if(now-started>5000)fallback();return}
  if(mode==='avc'&&now-lastDecoded>3500){fallback()}
  if(settings.vary&&now-lastRate>=8000){
   lastRate=now;bitrate=Math.round(settings.bitrate*1e6*(.65+.35*(.5+.5*Math.sin(now/12000))));
   if(mode==='avc')worker?.postMessage({type:'rate',generation,bitrate});
  }
  if(mode==='avc'){
   if(waiting>=2){discarded++;return}
   let frame;
   try{
    if(source.width!==w||source.height!==h){stage.width=w;stage.height=h;stageCtx.drawImage(source,0,0,w,h);frame=new VideoFrame(stage,{timestamp:Math.round(now*1000)})}
    else frame=new VideoFrame(source,{timestamp:Math.round(now*1000)});
    worker.postMessage({type:'frame',generation,frame},[frame]);waiting++;
   }catch{frame?.close();fallback()}
  }else if(mode==='approx'&&!fallbackPending){
   // Clearly labelled fallback: downsample pixels, not a software H.264 encoder.
   const scale=Math.min(1,Math.max(.22,Math.sqrt((bitrate||settings.bitrate*1e6)/6e6)));
   const sw=Math.max(2,Math.round(w*scale)),sh=Math.max(2,Math.round(h*scale));
   if(stage.width!==sw||stage.height!==sh){stage.width=sw;stage.height=sh}
   stageCtx.drawImage(source,0,0,sw,sh);const g=generation;fallbackPending=true;
   createImageBitmap(stage).then(frame=>{if(g!==generation){frame.close();return}enqueue(frame,now)}).catch(()=>{if(g===generation){mode='raw';display.hidden=true}}).finally(()=>{if(g===generation)fallbackPending=false});
  }
 }
 function present(now){
  if(now-statsStart>=1000){stats={fps:presented*1000/(now-statsStart),age:presented?ageSum/presented:0,decodeAge:decoded?decodeAgeSum/decoded:0,discarded};presented=discarded=ageSum=decoded=decodeAgeSum=0;statsStart=now}
  if(!settings.enabled||!ctx||mode==='raw'||mode==='starting')return;
  if(now-rateStart>=1000){measured=bytes*8/(now-rateStart)/1000;bytes=0;rateStart=now}
  if(now-lastEffect>=500){
   lastEffect=now;
   if(Math.random()<settings.freeze/200)freezeUntil=now+180+Math.random()*420;
   if(Math.random()<settings.blackout/400)blackUntil=now+200+Math.random()*400;
   if(Math.random()<settings.blocks/120){
    blockUntil=now+140+Math.random()*350;holes=[];
    for(let i=0;i<1+Math.floor(settings.blocks/18);i++){
     const x=Math.floor(Math.random()*Math.max(1,w/32))*32,y=Math.floor(Math.random()*Math.max(1,h/32))*32;
     holes.push([x,y,Math.min(w-x,32*(1+Math.floor(Math.random()*3))),Math.min(h-y,32*(1+Math.floor(Math.random()*3)))]);
    }
   }
  }
  if(now<blackUntil){ctx.fillStyle='#101010';ctx.fillRect(0,0,w,h);display.hidden=false;hasFrame=false;return}
  if(now<freezeUntil&&hasFrame)return;
  let next;
  while(queue.length&&queue[0].t+settings.delay<=now){if(next){next.frame.close();discarded++}next=queue.shift()}
  if(!next)return;
  try{
   ctx.save();ctx.imageSmoothingEnabled=mode!=='approx';
   if(hasFrame&&now<blockUntil&&holes.length){
    const path=new Path2D();path.rect(0,0,w,h);for(const r of holes)path.rect(...r);ctx.clip(path,'evenodd');
   }
   ctx.drawImage(next.frame,0,0,w,h);ctx.restore();display.hidden=false;hasFrame=true;presented++;ageSum+=Math.max(0,now-next.t);
  }catch{display.hidden=true;hasFrame=false;try{ctx.restore()}catch{}}
  finally{next.frame.close()}
 }
 function label(){if(!settings.enabled||mode==='raw')return 'RAW';if(mode==='avc')return 'AVC '+measured.toFixed(1)+' Mb/s';if(mode==='approx')return 'VIDEO FX';return 'VIDEO …'}
 function dispose(){generation++;worker?.terminate();worker=null;clearQueue();display.hidden=true;mode='raw'}
 return {configure,capture,present,label,dispose,stats:()=>({...stats,mode})};
}
export function installVideoSettings(preview){
 const key='sky.video.preview.v1',get=id=>document.getElementById(id);
 let s=normalizeVideoSettings();try{s=normalizeVideoSettings(JSON.parse(localStorage.getItem(key)||'{}'))}catch{}
 const dialog=get('videoSettings'),fields=['bitrate','delay','freeze','blocks','blackout'];
 function fill(){get('videoEnabled').checked=s.enabled;get('videoVary').checked=s.vary;for(const k of fields)get('video_'+k).value=String(s[k]);}
 function apply(){const raw={enabled:get('videoEnabled').checked,vary:get('videoVary').checked};for(const k of fields)raw[k]=Number(get('video_'+k).value);s=normalizeVideoSettings(raw);preview.configure(s);try{localStorage.setItem(key,JSON.stringify(s))}catch{}}
 get('openVideoMenu').onclick=()=>{fill();dialog.showModal()};
 get('videoApply').onclick=()=>{apply();dialog.close()};
 get('videoReset').onclick=()=>{s=normalizeVideoSettings(defaults);fill()};
 get('videoCancel').onclick=()=>dialog.close();
 fill();preview.configure(s);return dialog;
}
