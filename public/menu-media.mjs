// Local menu media; start loading independently of the game renderer.
export function normalizeMenuAudio(value={}){
 return {volume:Number.isFinite(value?.volume)?Math.max(0,Math.min(1,value.volume)):1,muted:value?.muted===true};
}
const installed=new WeakMap();
export function installMenuMedia(doc=document,store=null){
 if(installed.has(doc))return installed.get(doc);
 const video=doc.getElementById('menuBackground'),audio=doc.getElementById('menuMusic'),slider=doc.getElementById('menuVolume'),mute=doc.getElementById('menuMute'),output=doc.getElementById('menuVolumeValue');
 const key='sky.menu.audio.v1';let prefs=normalizeMenuAudio(),visible=true,blocked=false,videoFailed=false,audioFailed=false,pending=null,gain=1,fadeTimer=null,finishFade=null;
 try{store=store??localStorage;prefs=normalizeMenuAudio(JSON.parse(store.getItem(key)||'{}'));}catch{}
 const reduced=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true;
 function updateControls(){
  slider.value=String(Math.round(prefs.volume*100));output.textContent=slider.value+'%';
  mute.textContent=prefs.muted||prefs.volume===0?'已静音':audio.paused||blocked?'播放音乐':'静音';
  mute.setAttribute('aria-pressed',String(prefs.muted||prefs.volume===0));
 }
 function active(){return visible&&!doc.hidden&&!doc.body.classList.contains('hud-editing');}
 function wantsAudio(){return active()&&!audioFailed&&!prefs.muted&&prefs.volume>0;}
 function playVideo(){if(!video.paused)return;try{video.play()?.catch(()=>{});}catch{}}
 function playAudio(gesture=false){
  if(!wantsAudio()||(!gesture&&(blocked||pending||!audio.paused)))return;
  // A fresh user gesture may retry a rejected autoplay immediately.
  if(gesture)blocked=false;
  try{
   const attempt=audio.play();pending=attempt;
   Promise.resolve(attempt).then(()=>{if(pending!==attempt)return;pending=null;blocked=false;if(!wantsAudio())audio.pause();updateControls();},()=>{
    if(pending!==attempt)return;pending=null;blocked=wantsAudio();updateControls();
   });
  }catch{pending=null;blocked=wantsAudio();}
 }
 function sync(gesture=false){
  audio.volume=prefs.volume*gain;audio.muted=prefs.muted;
  if(active()&&!videoFailed&&!reduced())playVideo();else video.pause();
  if(wantsAudio())playAudio(gesture);else{pending=null;audio.pause();}
  updateControls();
 }
 function save(){try{store?.setItem(key,JSON.stringify(prefs));}catch{}}
 function unlock(e){if(!visible||e.target===mute||e.target===slider||!audio.paused&&!blocked)return;if(wantsAudio())sync(true);}
 // Click/keyboard activation is a browser-approved opportunity to start sound.
 doc.addEventListener('pointerup',unlock,true);doc.addEventListener('click',unlock,true);doc.addEventListener('keydown',unlock,true);
 doc.addEventListener('visibilitychange',()=>sync());
 slider.addEventListener('input',()=>{prefs.volume=Number(slider.value)/100;if(prefs.volume>0)prefs.muted=false;save();sync(true);});
 mute.addEventListener('click',()=>{
  if(prefs.volume===0){prefs.volume=1;prefs.muted=false;}
  else if(prefs.muted||audio.paused||blocked)prefs.muted=false;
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
 const controller={setVisible(v){cancelFade();visible=!!v;gain=1;sync();},fadeTo,sync:()=>sync()};
 installed.set(doc,controller);sync();return controller;
}
// The small module is also loaded directly by the HTML, before main.mjs.
if(typeof document!=='undefined'&&document.getElementById('menuBackground'))installMenuMedia();

/* Cinematic playback is clocked by the media itself, not the loading timer. */
export const TAKEOFF_MIN_SECONDS=7.5;
export const TAKEOFF_PREPARE_SECONDS=6.75;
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
   await wait(40);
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
