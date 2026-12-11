// Local menu media; preferences stay on this browser.
export function normalizeMenuAudio(value={}){
 return {volume:Number.isFinite(value?.volume)?Math.max(0,Math.min(1,value.volume)):.35,muted:value?.muted===true};
}
export function installMenuMedia(doc=document,store=null){
 const video=doc.getElementById('menuBackground'),audio=doc.getElementById('menuMusic'),slider=doc.getElementById('menuVolume'),mute=doc.getElementById('menuMute'),output=doc.getElementById('menuVolumeValue');
 const key='sky.menu.audio.v1';let prefs=normalizeMenuAudio(),visible=true,testing=false,unlocked=false,videoFailed=false,audioFailed=false;
 try{store=store??localStorage;prefs=normalizeMenuAudio(JSON.parse(store.getItem(key)||'{}'));}catch{}
 const reduced=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true;
 function play(el){if(!el.paused)return;try{el.play()?.catch(()=>{});}catch{}}
 function sync(){
  audio.volume=prefs.volume;audio.muted=prefs.muted;
  slider.value=String(Math.round(prefs.volume*100));output.textContent=slider.value+'%';
  mute.textContent=prefs.muted||prefs.volume===0?'已静音':unlocked?'静音':'播放音乐';mute.setAttribute('aria-pressed',String(prefs.muted||prefs.volume===0));
  const active=visible&&!doc.hidden&&!doc.body.classList.contains('hud-editing');
  if(active&&!testing&&!videoFailed&&!reduced())play(video);else video.pause();
  if(active&&!testing&&!audioFailed&&unlocked&&!prefs.muted&&prefs.volume>0)play(audio);else audio.pause();
 }
 function save(){try{store?.setItem(key,JSON.stringify(prefs));}catch{}}
 function unlock(e){if(!visible||e.target===mute)return;unlocked=true;sync();}
 doc.addEventListener('pointerdown',unlock);doc.addEventListener('keydown',unlock);doc.addEventListener('visibilitychange',sync);
 slider.addEventListener('input',()=>{prefs.volume=Number(slider.value)/100;if(prefs.volume>0)prefs.muted=false;unlocked=true;save();sync();});
 mute.addEventListener('click',()=>{if(prefs.volume===0){prefs.volume=.35;prefs.muted=false;}else if(unlocked||prefs.muted)prefs.muted=!prefs.muted;unlocked=true;save();sync();});
 video.addEventListener('error',()=>{videoFailed=true;video.classList.add('media-unavailable');});audio.addEventListener('error',()=>{audioFailed=true;});
 if(typeof MutationObserver!=='undefined')new MutationObserver(sync).observe(doc.body,{attributes:true,attributeFilter:['class']});
 sync();return {setVisible(v){visible=!!v;sync();},setTesting(v){testing=!!v;sync();},sync};
}
