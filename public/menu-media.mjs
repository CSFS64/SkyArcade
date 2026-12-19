// Local menu media; start loading independently of the game renderer.
export function normalizeMenuAudio(value={}){
 return {volume:Number.isFinite(value?.volume)?Math.max(0,Math.min(1,value.volume)):1,muted:value?.muted===true};
}
const installed=new WeakMap();
export function installMenuMedia(doc=document,store=null){
 if(installed.has(doc))return installed.get(doc);
 const video=doc.getElementById('menuBackground'),audio=doc.getElementById('menuMusic'),slider=doc.getElementById('menuVolume'),mute=doc.getElementById('menuMute'),output=doc.getElementById('menuVolumeValue');
 const entry=doc.getElementById('startGame'),overlay=doc.getElementById('overlay'),shell=doc.getElementById('menuShell'),footer=doc.getElementById('menuFooter');
 let entered=!entry,resolveEntry;
 const entryReady=entered?Promise.resolve():new Promise(resolve=>{resolveEntry=resolve});
 const key='sky.menu.audio.v1';let prefs=normalizeMenuAudio(),visible=true,blocked=false,videoFailed=false,audioFailed=false,pending=null,gain=1,fadeTimer=null,finishFade=null;
 try{store=store??localStorage;prefs=normalizeMenuAudio(JSON.parse(store.getItem(key)||'{}'));}catch{}
 const reduced=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true;
 function updateControls(){
  slider.value=String(Math.round(prefs.volume*100));output.textContent=slider.value+'%';
  mute.textContent=prefs.muted||prefs.volume===0?'取消静音':'静音';
  mute.setAttribute('aria-pressed',String(prefs.muted||prefs.volume===0));
 }
 function active(){return visible&&!doc.hidden&&!doc.body.classList.contains('hud-editing');}
 function wantsAudio(){return entered&&active()&&!audioFailed&&!prefs.muted&&prefs.volume>0;}
 function playVideo(){if(!video.paused)return;try{video.play()?.catch(()=>{});}catch{}}
 function playAudio(gesture=false,retry=false){
  if(!wantsAudio()||(!gesture&&((blocked&&!retry)||pending||!audio.paused)))return;
  // A fresh user gesture may retry a rejected autoplay immediately.
  if(gesture)blocked=false;
  try{
   const attempt=audio.play();pending=attempt;
   Promise.resolve(attempt).then(()=>{if(pending!==attempt)return;pending=null;blocked=false;if(!wantsAudio())audio.pause();updateControls();},()=>{
    if(pending!==attempt)return;pending=null;blocked=wantsAudio();updateControls();
   });
  }catch{pending=null;blocked=wantsAudio();updateControls();}
 }
 function sync(gesture=false,retry=false){
  audio.volume=prefs.volume*gain;audio.muted=prefs.muted;
  if(active()&&!videoFailed&&!reduced())playVideo();else video.pause();
  if(wantsAudio())playAudio(gesture,retry);else{pending=null;audio.pause();}
  updateControls();
 }
 function save(){try{store?.setItem(key,JSON.stringify(prefs));}catch{}}
 function unlock(e){if(!visible||e.target===mute||e.target===slider||!audio.paused&&!blocked)return;if(wantsAudio())sync(true);}
 // Enter through a real button activation before beginning the performance test.
 function enter(gesture){
  if(entered)return;entered=true;
  sync(gesture); // Normal entry still starts sound in the user's click.
  entry.hidden=true;overlay.dataset.page='account';shell.hidden=false;footer.hidden=false;
  overlay.classList.add('menu-enter');resolveEntry?.();
 }
 entry?.addEventListener('click',()=>enter(true));
 // Click/keyboard activation is a browser-approved opportunity to start sound.
 doc.addEventListener('pointerup',unlock,true);doc.addEventListener('click',unlock,true);doc.addEventListener('keydown',unlock,true);
 doc.addEventListener('visibilitychange',()=>sync(false,!doc.hidden));
 // Retry after the browser restores focus or the page. Never pretend a script event is a user gesture.
 doc.defaultView?.addEventListener('focus',()=>sync(false,true));
 doc.defaultView?.addEventListener('pageshow',()=>sync(false,true));
 slider.addEventListener('input',()=>{prefs.volume=Number(slider.value)/100;if(prefs.volume>0)prefs.muted=false;save();sync(true);});
 mute.addEventListener('click',()=>{
  if(prefs.volume===0){prefs.volume=1;prefs.muted=false;}
  else if(prefs.muted)prefs.muted=false;
  else prefs.muted=true;
  save();sync(true);
 });
 video.addEventListener('error',()=>{videoFailed=true;video.classList.add('media-unavailable');});
 audio.addEventListener('error',()=>{audioFailed=true;updateControls();});
 audio.addEventListener('playing',updateControls);audio.addEventListener('pause',updateControls);
 if(typeof MutationObserver!=='undefined')new MutationObserver(()=>sync()).observe(doc.body,{attributes:true,attributeFilter:['class']});
 function cancelFade(){if(fadeTimer!==null)clearInterval(fadeTimer);fadeTimer=null;const done=finishFade;finishFade=null;done?.();}
 function fadeTo(target,ms=650){
  cancelFade();target=Math.min(1,Math.max(0,target));
  if(ms<=0||gain===target){gain=target;sync();return Promise.resolve();}
  const start=performance.now(),from=gain;
  return new Promise(resolve=>{finishFade=resolve;fadeTimer=setInterval(()=>{
   const t=Math.min(1,(performance.now()-start)/ms);gain=from+(target-from)*t;audio.volume=prefs.volume*gain;
   if(t>=1)cancelFade();
  },16);});
 }
 const controller={waitForEntry:()=>entryReady,reopenAccount:()=>enter(false),setVisible(v){cancelFade();visible=!!v;gain=1;sync();},fadeTo,sync:()=>sync()};
 installed.set(doc,controller);sync();return controller;
}
// The small module is also loaded directly by the HTML, before main.mjs.
if(typeof document!=='undefined'&&document.documentElement.dataset.skyDevice!=='mobile'&&document.getElementById('menuBackground'))installMenuMedia();

/* Cinematic playback is clocked by the media itself, not the loading timer. */
export const TAKEOFF_MIN_SECONDS=7;
// Latest media time by which the flight should be prepared; preparation now starts with the film.
export const TAKEOFF_PREPARE_SECONDS=6.25;
export function takeoffTailGain(time,start,end){
 if(!Number.isFinite(end)||end<=start)return 0;
 return Math.max(0,Math.min(1,(end-time)/(end-start)));
}
export function createTakeoffMedia(video,{now=()=>performance.now(),wait=ms=>new Promise(r=>setTimeout(r,ms)),stallMs=10000}={}){
 let generation=0,tailTimer=null;
 function stop(){
  generation++;if(tailTimer!==null)clearInterval(tailTimer);tailTimer=null;
  video.pause();try{video.currentTime=0;}catch{}video.volume=1;video.muted=false;
 }
 // Called synchronously in the Takeoff button's activation handler.
 function start(){
  stop();const g=generation;
  let play;try{play=video.play();}catch{return Promise.resolve(false);}
  return new Promise(resolve=>{
   let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);if(!ok&&g===generation)stop();resolve(ok&&g===generation);};
   const timer=setTimeout(()=>finish(false),6000);
   Promise.resolve(play).then(()=>finish(true),()=>finish(false));
  });
 }
 async function waitUntil(seconds){
  const g=generation;let last=video.currentTime,changed=now();
  for(;;){
   if(g!==generation||video.error)return false;
   if(video.currentTime>=seconds)return true;
   if(video.ended||(Number.isFinite(video.duration)&&video.duration<seconds))return false;
   if(video.currentTime>last+.005){last=video.currentTime;changed=now();}
   if(now()-changed>=stallMs)return false;
   // Poll faster as the target approaches, so the cut lands within a few ms of the media time.
   const rate=video.playbackRate>0?video.playbackRate:1,left=(seconds-video.currentTime)/rate*1000;
   await wait(Math.max(4,Math.min(40,left-2)));
  }
 }
 function fadeTail(){
  const g=generation,start=video.currentTime,end=video.duration;
  if(video.ended||!Number.isFinite(end)||end<=start){stop();return;}
  if(tailTimer!==null)clearInterval(tailTimer);
  let last=start,changed=now();
  const tick=()=>{
   if(g!==generation)return;
   if(video.currentTime>last+.005){last=video.currentTime;changed=now();}
   video.volume=takeoffTailGain(video.currentTime,start,end);
   if(video.ended||video.error||video.currentTime>=end||now()-changed>=stallMs)stop();
  };
  tailTimer=setInterval(tick,25);tick();
 }
 return {start,waitUntil,fadeTail,stop};
}

/* Original, short two-source screen transition. No pixel readback or changes
   to either source; compose horizontally fragmented images on a temporary canvas. */
export const TAKEOFF_TRANSITION_MS=520;
export function transitionElapsed(elapsed,delta){return Math.min(TAKEOFF_TRANSITION_MS,elapsed+Math.max(0,Math.min(50,Number.isFinite(delta)?delta:0)));}
export function transitionBands(progress){
 const t=Math.max(0,Math.min(1,progress));
 return Array.from({length:16},(_,i)=>{
  const order=((i*7+3)%16)/15;
  const cut=.10+order*.48;
  const blend=Math.max(0,Math.min(1,(t-cut)/.19));
  const pulse=Math.sin(Math.PI*blend);
  const direction=i%2?1:-1;
  return {y:i/16,height:1/16,blend,shift:direction*pulse*(.009+(i%4)*.008),pulse};
 });
}
function drawFitted(ctx,source,w,h,cover){
 const sw=source.videoWidth||source.width,sh=source.videoHeight||source.height;
 if(!sw||!sh)throw Error('transition source unavailable');
 const scale=(cover?Math.max:Math.min)(w/sw,h/sh),dw=sw*scale,dh=sh*scale;
 ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
 ctx.drawImage(source,(w-dw)/2,(h-dh)/2,dw,dh);
}
export function createTakeoffTransition(canvas,film,live,{doc=document,raf=requestAnimationFrame,caf=cancelAnimationFrame,now=()=>performance.now()}={}){
 let frame=null,finish=null;
 function stop(){
  if(frame!==null)caf(frame);frame=null;canvas.hidden=true;
  const done=finish;finish=null;done?.();
 }
 async function play(){
  stop();
  const ctx=canvas.getContext('2d',{alpha:false});
  const a=doc.createElement('canvas'),b=doc.createElement('canvas');
  const ca=a.getContext('2d',{alpha:false}),cb=b.getContext('2d',{alpha:false});
  if(!ctx||!ca||!cb)return;
  const vw=Math.max(1,canvas.clientWidth||globalThis.innerWidth||1280),vh=Math.max(1,canvas.clientHeight||globalThis.innerHeight||720);
  const scale=Math.min(1,1280/vw,720/vh),w=Math.max(2,Math.round(vw*scale)),h=Math.max(2,Math.round(vh*scale));
  canvas.width=a.width=b.width=w;canvas.height=a.height=b.height=h;
  try{drawFitted(ca,film,w,h,true);drawFitted(cb,live,w,h,false);ctx.drawImage(a,0,0);}catch{return;}
  canvas.hidden=false;
  let previous=now(),elapsed=0;
  await new Promise(resolve=>{
   finish=resolve;
   const tick=()=>{
    const time=now();elapsed=transitionElapsed(elapsed,time-previous);previous=time;const t=elapsed/TAKEOFF_TRANSITION_MS;
    try{
     drawFitted(ca,film,w,h,true); // Incoming frame is held throughout the short transfer.
     ctx.globalAlpha=1;ctx.drawImage(b,0,0);
     for(const band of transitionBands(t)){
      const y=Math.floor(band.y*h),bottom=Math.floor((band.y+band.height)*h),height=bottom-y;if(height<1)continue;
      const shift=Math.round(band.shift*w);
      ctx.save();ctx.beginPath();ctx.rect(0,y,w,height);ctx.clip();
      ctx.globalAlpha=1-band.blend;ctx.drawImage(a,0,y,w,height,shift,y,w,height);
      if(band.pulse>.15){
       // Narrow displaced fragments carry the actual incoming picture, not decorative lines.
       const x=Math.floor(((y*13+Math.floor(t*18)*37)%Math.max(1,w*.65))),bw=Math.max(2,Math.round(w*(.15+(y%7)*.025)));
       ctx.globalAlpha=.35*band.pulse;ctx.filter='hue-rotate(22deg) saturate(1.5)';
       ctx.drawImage(b,x,y,Math.min(bw,w-x),height,x-shift,y,Math.min(bw,w-x),height);
       ctx.filter='none';ctx.globalAlpha=.12*band.pulse;ctx.fillStyle=shift<0?'#67e5ed':'#ff525c';ctx.fillRect(x,y,Math.min(bw,w-x),Math.min(2,height));
      }
      ctx.restore();
     }
     ctx.globalAlpha=1;
    }catch{stop();return;}
    if(t>=1){stop();return;}frame=raf(tick);
   };
   frame=raf(tick);
  });
 }
 return {play,stop};
}
