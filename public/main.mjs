import {makeMissionUI,makeTeamMenu,sessionExitNotice} from './mission-ui.mjs';
import {makeAircraftAvatar,makeWalkerAvatar,remoteSet} from './avatars.mjs';
import {FLIGHT_HORIZONTAL_FOV} from './ground-overlay.mjs';
import * as THREE from '/vendor/three.module.js';
import {makeGpuProfiler} from './render-profiler.mjs';
import {height,shade} from './terrain.mjs';
import {elevation} from './world-pack.mjs';
import {createGameVideoQuality} from './game-video-quality.mjs';
import {runVideoPreflight,canEnterWorld,tutorialPath,preflightGuidance} from './video-preflight.mjs';
import {installMenuMedia,createTakeoffMedia,createTakeoffTransition,TAKEOFF_MIN_SECONDS,TAKEOFF_PREPARE_SECONDS} from './menu-media.mjs';
import {decorate} from './scenery.mjs';
import {HAZE_COLOR,rangeDensity} from './atmosphere.mjs';
import {makeVisualLighting,makeSceneOutput} from './visual-lighting.mjs';
import {createWorldViewClock,nightVisionAt,visualWeatherLabel,worldClockLabel,worldTimeLabel} from './world-light.mjs';
import {DEFAULTS,normalizeSettings,readAxis,readButton,buttonDown,choosePad,mouseAxes,mixGameInputs,automaticInputMode,INPUT_ACTIONS,HOLD_ACTIONS,eventBinding,actionForBinding,permittedKeyMap,bindingLabel,releaseBinding,bindingAxis} from './controller.mjs';
import {makeVideoPreview,normalizePresentation,makeImageBalance,formatFlightDistance,linkQualityDisplay,formatSignalTelemetry,VIDEO_BASELINE,fitVideoViewport} from './video-preview.mjs';
import {endScreenTiming,endCountdown,isCrash} from './game-end.mjs';
import {thermalClimate} from './thermal.mjs';
import {makeCrashFx} from './crash-fx.mjs';
import {makeDestruction} from './destruction.mjs';
import {BUILDINGS,setBuildingHidden} from './countryside-props.mjs';
import {nearGroundHeight} from './countryside-layout.mjs';
import {makeCompass,makeRollIndicator,installHudTextSettings,installHudLayoutEditor,installDialogDismiss,HUD_INTERVAL_MS} from './hud-compass.mjs';
const $=id=>document.getElementById(id), canvas=$('view'), keys=new Set();
function writeText(id,value){const el=$(id);if(el.textContent!==value)el.textContent=value;}
const compass=makeCompass($('hudCompass')),rollHud=makeRollIndicator($('hudRoll')),hudTextDialog=installHudTextSettings(rollHud),hudLayout=installHudLayoutEditor(rollHud,hudTextDialog);
let lastHud=-Infinity,hudVisible=false,hudVersion=0,sentHudVersion=-1;
document.addEventListener('sky-hud-saved',()=>{hudVersion++;});
const renderLimit=VIDEO_BASELINE.fps;
const videoPreview=makeVideoPreview(canvas,$('videoView'),renderLimit),balance=makeImageBalance(canvas);
let presentation=normalizePresentation(),gameVideoQuality=null,preflightResult=null,preflightBusy=false,preflightReady=false;
const failureKey='sky.preflight.720p.failures';let preflightFailures=0;
try{preflightFailures=Math.max(0,Math.min(2,Number(sessionStorage.getItem(failureKey))||0));}catch{}
function rememberPreflightFailureCount(count){preflightFailures=Math.max(0,Math.min(2,count));try{sessionStorage.setItem(failureKey,String(preflightFailures));}catch{}}
function showPreflightGuidance(passed){const g=preflightGuidance(passed,preflightFailures);writeText('videoCheckHint',g.hint);$('videoCheckHint').hidden=false;$('videoCheckHelp').hidden=false;writeText('videoResizeHint',g.resizeHint);$('videoResizeHint').hidden=!g.resizeHint;}
const menuMedia=installMenuMedia(),takeoffMedia=createTakeoffMedia($('takeoffVideo')),takeoffTransition=createTakeoffTransition($('takeoffTransition'),$('takeoffVideo'),$('videoView'));
let menuSwitching=false,launching=false,launchStarted=false,preparingScene=false,transferActive=false;
videoPreview.suspend();document.body.classList.add('menu-open');
const grade={settings:()=>presentation.grade};
function applyPresentation(value){if(endDrain)return;const next=normalizePresentation(value);videoPreview.configure(next.video);presentation=next;}
async function syncPresentation(){applyPresentation(await api('/api/presentation',undefined,false));}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// The display viewport may resize, but source sampling, aspect and codec remain fixed.
function displaySize(){return [VIDEO_BASELINE.width,VIDEO_BASELINE.height];}
function resizeView(){
 const r=fitVideoViewport(innerWidth,innerHeight);
 for(const el of [canvas,$('videoView'),$('endFrame')]){
  Object.assign(el.style,{position:'fixed',inset:'auto',width:r.width+'px',height:r.height+'px',left:r.left+'px',top:r.top+'px',transform:'none'});
 }
 camera.aspect=VIDEO_BASELINE.width/VIDEO_BASELINE.height;camera.fov=2*Math.atan(Math.tan(FLIGHT_HORIZONTAL_FOV/2)/camera.aspect)*180/Math.PI;camera.updateProjectionMatrix();
}
let sessionEnding=false;
let walkerAvatars=null; // residents on foot in the same world (first-person walk, --visit)
let gpuProfiler=null;let renderer,scene,camera,lighting,sceneOutput,seed,local,token,scenery,worldRevision,joined=false,peers=null,link=null,netTimer=null,netEpoch=0;
let flight={speed:0,power:.65,pitch:0,bank:0,heading:0};
let crashFx=null,crashSeq=-1,damageSeq=-1,damageEpoch=-1,destruction=null; // shared crash explosions (crash-fx.mjs)
let contact=null,carRows=[],sweepFlight;
async function prepareContact(world){
 if(world.generator!=='fictional-rolling-v1')return;
 const {makeSceneryContact}=await import('./scenery-contact.mjs');
 contact=await makeSceneryContact(world);
 let warmed=-Infinity;
 sweepFlight=(a,b)=>{
  const clearance=Math.min(a.y-elevation(world,a.x,a.z),b.y-elevation(world,b.x,b.z));
  if(clearance<150&&performance.now()-warmed>1500){contact.warm(a);warmed=performance.now()}
  if(clearance>=90)return;
  const cars=carRows.filter(([,id,x,z])=>Math.abs(x-b.x)<25&&Math.abs(z-b.z)<25)
   .map(([,id,x,z,yaw])=>[id,x,z,yaw,x,z,yaw]);
  return contact(a,b,cars);
 };
}
function acceptCrashes(r){
 if(r?.ambient?.cars)carRows=r.ambient.cars;
 if(contact&&r){
  if(Number.isSafeInteger(r.damageEpoch)&&r.damageEpoch!==damageEpoch)contact.restore();
  for(const event of r.crashes||[])contact.snapshot(event.damage);
  contact.snapshot(r.damage);
 }
 if(!crashFx||!r)return;if(r.weather)crashFx.setWind(r.weather);if(Array.isArray(r.crashes))crashFx.sync(r.crashes);if(Number.isSafeInteger(r.crashSeq))crashSeq=r.crashSeq;if(destruction&&Number.isSafeInteger(r.damageEpoch)&&r.damageEpoch!==damageEpoch){if(damageEpoch>=0)destruction.reset();damageEpoch=r.damageEpoch;}if(destruction){destruction.crashes(r.crashes);destruction.snapshot(r.damage);}if(Number.isSafeInteger(r.damageSeq))damageSeq=r.damageSeq;}
const worldViewClock=createWorldViewClock(),worldClock=now=>worldViewClock.epoch(now);
let clockMode='real',clockRequest=null;
function syncClock(){
 if(clockRequest)return clockRequest;
 const start=performance.now();
 clockRequest=api('/api/clock',undefined,false).then(r=>{
  if(!worldViewClock.update(r,start,performance.now()))throw Error('无效的世界时间');
  clockMode=r.mode;
 }).finally(()=>{clockRequest=null});
 return clockRequest;
}
let flightKind=null,leavingFlight=false;
let watching=null,watchPending=false,watchEpoch=0,watchTimer=null,watchKey='';
try{watchKey=sessionStorage.getItem('sky.spectate.seen')||'';}catch{}
let throttle=.65, needsRestart=false, endAt=null, endCapture=false, endDrain=false, endNoticeAt=null, endMenu=false;
const desiredPos=new THREE.Vector3(),desiredRot=new THREE.Quaternion();
const pos=new THREE.Vector3(), rot=new THREE.Quaternion(), euler=new THREE.Euler(0,0,0,'YXZ');
const forward=new THREE.Vector3(), targetQ=new THREE.Quaternion();
let ownAircraft,externalView=false,externalViewAllowed=false;
function cameraPose(){
 camera.position.copy(pos);camera.quaternion.copy(rot);
 if(!ownAircraft)return;
 const model=ownAircraft.object;
 const showExternal=externalViewAllowed===true&&externalView;
 model.visible=showExternal;
 model.position.copy(pos);model.quaternion.copy(rot);
 if(showExternal){
  camera.translateZ(8.1);camera.translateY(2.15);camera.rotateX(-.22);
 }
}
function initWorld(world){
 const flightCoverage=new URLSearchParams(location.search).get('sceneaa')!=='0';
 gameVideoQuality=createGameVideoQuality(world,(x,z)=>elevation(world,x,z));
 const s=world.seed;seed=s; renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});renderer.setPixelRatio(1);renderer.setSize(...displaySize(),false);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.94;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
 scene=new THREE.Scene();
 peers=remoteSet(scene,makeAircraftAvatar);
 ownAircraft=makeAircraftAvatar();ownAircraft.object.visible=false;scene.add(ownAircraft.object);
 walkerAvatars=remoteSet(scene,makeWalkerAvatar);scene.background=new THREE.Color(HAZE_COLOR);scene.fog=new THREE.FogExp2(HAZE_COLOR,1/14000);camera=new THREE.PerspectiveCamera(60,VIDEO_BASELINE.width/VIDEO_BASELINE.height,1,20000);resizeView();
 gpuProfiler=makeGpuProfiler(renderer.getContext(),recordStage);const shadowRender=renderer.shadowMap.render;renderer.shadowMap.render=function(...args){return timedStage('shadowSubmit',()=>shadowRender.apply(this,args));};
 lighting=makeVisualLighting(scene,camera,renderer);sceneOutput=makeSceneOutput(renderer,timedStage,{flightCoverage});
 let ground=null;if(world.generator==='legacy-island-v1'){ground=new THREE.PlaneGeometry(11000,11000,320,320);ground.rotateX(-Math.PI/2);const a=ground.attributes.position,colors=[];for(let i=0;i<a.count;i++){let x=a.getX(i),z=a.getZ(i),h=height(x,z,s);a.setY(i,h);colors.push(...shade(x,z,h,s));}ground.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));ground.computeVertexNormals();ground.userData.heightAt=(x,z)=>height(x,z,s);}else{scene.fog.density=rangeDensity(world.tileSize);}scenery=decorate(scene,renderer,ground,world,lighting.shared,timedStage,world.spawn,{flightCoverage});
 try{crashFx=makeCrashFx(scene,{renderer,light:lighting.shared,groundAt:world.generator==='fictional-rolling-v1'?(x,z)=>nearGroundHeight(world,x,z):ground?.userData?.heightAt??((x,z)=>elevation(world,x,z))});}catch(e){console.warn('Crash effects unavailable:',e.message);}try{destruction=makeDestruction(scene,{buildings:BUILDINGS,setHidden:setBuildingHidden,groundAt:(x,z)=>nearGroundHeight(world,x,z),register:()=>lighting.register(),crashFx});}catch(e){console.warn('Building destruction unavailable:',e.message);}
 pos.set(world.spawn.x,world.spawn.y,world.spawn.z);desiredPos.copy(pos);cameraPose();
 addEventListener('resize',resizeView);
}
function syncPeers(list){
 peers.sync(list,local?.id);
 writeText('peers','在线玩家：'+peers.size);
}
async function api(path,body,auth=true){
 const credential=auth?token:path==='/api/join'?body?.token:null;
 if(sessionEnding)throw Object.assign(Error('会话已结束'),{status:401,code:'session_invalid'});
 const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:{
  ...(worldRevision?{'X-Sky-World':worldRevision}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),
  ...(auth&&credential?{Authorization:'Bearer '+credential}:{})
 },body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(path==='/api/civilian/step'?4000:15000)});
 let data;
 try{data=await response.json();}catch(e){if(response.ok)throw e;}
 if(sessionEnding||credential&&credential!==token)throw Object.assign(Error('会话已结束'),{status:401,code:'session_invalid'});
 if(response.ok)return data;
 const error=Object.assign(Error(data?.error||`${path}: HTTP ${response.status}`),{reason:data?.reason,lastState:data?.lastState,status:response.status,code:data?.code});
 if(credential&&response.status===401&&['session_replaced','session_invalid','session_maintenance'].includes(error.code))missionUI.invalidateSession(error.code,credential);
 throw error;
}
let groundWindow=null,groundAddress=null,groundCredential=null,groundOpening=false;
async function openGroundStation(feedbackId=null){
 const feedback=text=>{
  const id=feedbackId??($('teamSpawn').hidden?'message':'teamMapStatus');
  if(id==='teamMapStatus')$(id).dataset.error='true';
  writeText(id,text);
 };
 const reuse=!!groundWindow&&!groundWindow.closed;
 const win=reuse?groundWindow:window.open('about:blank','_blank');
 if(!win){feedback('请允许浏览器打开新窗口');return;}
 win.focus();
 if(reuse&&groundOpening)return;
 if(!reuse){groundWindow=win;groundAddress=null;groundCredential=null;win.opener=null;}
 const credential=token;
 groundOpening=true;
 try{
  // The read-only pairing code is refreshed independently of the static map shell.
  const [info,pair]=await Promise.all([groundAddress?null:api('/api/ground-station/info',undefined,false),
   credential?api('/api/ground-station/pair',{}):null]);
  if(win.closed||win!==groundWindow||credential!==token)return;
  if(info){
   if(!info.enabled)throw Error('地面站端口未启用');
   const url=info.publicUrl?new URL(info.publicUrl):new URL(location.origin);
   if(!info.publicUrl){url.port=String(info.port);url.pathname='/';}
   if(!['http:','https:'].includes(url.protocol))throw Error('地面站地址无效');
   groundAddress=url.href;
  }
  const url=new URL(groundAddress);
  if(reuse)try{
   const current=new URL(win.location.href);
   if(current.origin===url.origin&&current.pathname===url.pathname){
    const failed=win.document.documentElement.dataset.groundLoadFailed==='true';
    if(!credential&&!groundCredential&&!failed)return;
    const retry=failed?String(Date.now()):current.searchParams.get('mapRetry');
    if(retry)url.searchParams.set('mapRetry',retry);
   }
  }catch{} // A companion on another authorized origin cannot be inspected.
  if(pair?.code)url.searchParams.set('session','pair');else url.searchParams.delete('session');
  // A same-path hash update reaches the existing companion without reloading its map.
  url.hash=pair?.code?'pair='+encodeURIComponent(pair.code):'';
  win.location.replace(url.href);groundCredential=credential;
 }catch(e){if(!reuse){win.close();groundAddress=null;}if(!sessionEnding)feedback('地面站打开失败：'+e.message);}
 finally{if(win===groundWindow)groundOpening=false;}
}
$('openGroundStation').onclick=()=>void openGroundStation();
$('teamOpenGround').onclick=e=>{e.preventDefault();void openGroundStation();};
function restore(p,instant=false){desiredPos.set(p.x,p.y,p.z);desiredRot.set(p.qx,p.qy,p.qz,p.qw).normalize();if(p.speed!==undefined){flight=p;throttle=p.power??throttle;}if(instant){pos.copy(desiredPos);rot.copy(desiredRot);cameraPose();}}
const isolatedSession=new URLSearchParams(location.search).get('guest')==='1';
const prebootTeam=globalThis[Symbol.for('sky.team.document')];
const teamDocument=prebootTeam?.id??Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('');
let teamSerial=prebootTeam?.seq??0,leaseCredential=null,teamNoticeKey='',teamNoticeTimer=null;
try{
 teamNoticeKey=sessionStorage.getItem('sky.team.hostNotice')||'';
 if(!sessionExitNotice())leaseCredential=(isolatedSession?sessionStorage:localStorage).getItem(isolatedSession?'sky.isolated.session':'sky.session');
}catch{}
function teamPresence(closing=false,credential=token||leaseCredential){
 if(!credential||sessionEnding)return;
 leaseCredential=credential;
 const payload={doc:teamDocument,seq:++teamSerial,closing};
 // Keepalive uses the existing game's session credential, not a room bearer.
 void fetch('/api/team/presence',{method:'POST',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json',
  ...(worldRevision?{'X-Sky-World':worldRevision}:{})},body:JSON.stringify(payload),keepalive:closing}).catch(()=>{});
}
setInterval(()=>{if(token)teamPresence();},8000);
function showHostChange(change,isHost){
 if(!change?.key||change.key===teamNoticeKey)return;
 teamNoticeKey=change.key;
 try{sessionStorage.setItem('sky.team.hostNotice',change.key);}catch{}
 const self=isHost??change.id===(local?.id??teamMenu.selfId());
 writeText('teamEvent',self?'原房主已掉线，你现在是房主。':'原房主已掉线，'+change.name+' 已成为房主。');
 $('teamEvent').hidden=false;clearTimeout(teamNoticeTimer);
 teamNoticeTimer=setTimeout(()=>{$('teamEvent').hidden=true;},6500);
}
function persistFlightToken(){try{if(isolatedSession)sessionStorage.setItem('sky.isolated.session',token);else localStorage.setItem('sky.session',token);}catch{}}
const missionUI=makeMissionUI({api,isolated:isolatedSession,getToken:()=>token,setToken:t=>{token=t;leaseCredential=t;if(t)teamPresence(false,t);},isJoined:()=>joined,isFlying:()=>joined&&!launching&&!needsRestart,onMode:mode=>writeText('menuStage',mode==='register'?'账号注册':'账号登录'),onLogout:()=>{joined=false;clearInterval(netTimer);location.reload();},onLogoutError:message=>writeText('message','退出登录失败：'+message),onSessionLoss:handleSessionLoss});
function handleSessionLoss(){
 if(sessionEnding)return;
 sessionEnding=true;
 joined=false;++netEpoch;clearInterval(netTimer);netTimer=null;link?.close();
 keys.clear();clearMouse();videoPreview.suspend();takeoffMedia.stop();
 location.reload();
}
const teamMenu=makeTeamMenu({
 api,getToken:()=>token,inFlight:()=>joined&&!needsRestart,showPage:showMenuPage,
 canLaunch:canLaunchNow,startFlight:launchFlight,startWatch:startSpectating,onWatchIntent:applyWatchIntent,
 onHostChange:showHostChange,onTeamPresence:()=>teamPresence(),
 prepare:async()=>{
  if(token)return;
  const r=await api('/api/join',{name:$('name').value,prepare:true},false);
  token=r.token;local=r.player;persistFlightToken();
 }
});
async function beginFlight(mode,hold){
 const data=await api('/api/join',{token:token||undefined,name:$('name').value,prepare:true},false);
 token=data.token;local=data.player;persistFlightToken();
 const hudSent=hudVersion;
 const scope=crypto.randomUUID().replaceAll('-','');
 const [{createEngine,protocol},{FlightLink}]=await Promise.all([import('./fdm/engine.mjs'),import('./fdm/link.mjs')]);
 const engine=await createEngine();
 const r=await api('/api/civilian/begin',{protocol,flightNetVersion:1,flightNetScope:scope,mode,hold,name:$('name').value,osd:hudLayout.savedProfile()});
 try{
  link=new FlightLink(engine,r,{token,world:worldRevision,post:body=>api('/api/civilian/step',body),
   onState:receiveFlight,onError:flightFailed,sweep:sweepFlight});
 }catch(e){
  await api('/api/civilian/exit',{flightNetScope:scope,flightNetId:r.net?.id}).catch(()=>{});throw e;
 }
 sentHudVersion=hudSent;
 teamMenu.sync(r.team??null);restore(link.state,true);scenery.acceptAmbient(r.ambient);carRows=r.ambient?.cars??[];
 if(r.station)gameVideoQuality?.setStation(r.station);
 gameVideoQuality?.reset();videoPreview.resetQuality();compass.setWeather(r.weather);
 // Set the virtual view once per confirmed takeoff, before warming the first rendered frames.
 const viewTime=worldViewClock.read(performance.now());
 setThermalView(nightVisionAt(viewTime?.epochMs),{quiet:true});
 syncPeers(r.peers);walkerAvatars?.sync(r.walkers);
 flightKind=mode;joined=true;needsRestart=false;++netEpoch;clearEndScreen();
 missionUI.renderAccount();setLobby(false);writeText('net','已连接');
 clearInterval(netTimer);netTimer=setInterval(network,50);
}
const prefKey='sky.controller.v2';
let prefs=normalizeSettings();try{prefs=normalizeSettings(JSON.parse(localStorage.getItem(prefKey)||'{}'));}catch{}
const dialog=$('controllerSettings'),flightMenu=$('flightMenu');
let mousePoint=null;
function clearMouse(){mousePoint=null}
function currentMouse(){if(!mousePoint)return {roll:0,pitch:0};const r=canvas.getBoundingClientRect();return mouseAxes(mousePoint.x-r.left,mousePoint.y-r.top,r.width,r.height,prefs);}
canvas.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&joined&&!inputBlocked()&&!needsRestart&&prefs.mode==='mouse')mousePoint={x:e.clientX,y:e.clientY};});
canvas.addEventListener('pointerleave',clearMouse);
canvas.addEventListener('pointercancel',clearMouse);
addEventListener('resize',clearMouse);
document.addEventListener('dragstart',e=>{
 if(e.target instanceof Element&&!e.target.closest('input:not([readonly]),textarea,[contenteditable="true"],#hudEditor'))
  e.preventDefault();
});
const allPads=()=>Array.from(navigator.getGamepads?.()||[]).filter(p=>p?.connected);
const selectedPad=()=>choosePad(allPads(),prefs)||choosePad(allPads(),{device:''});
function syncInputMode(){const mode=automaticInputMode(allPads());if(!prefs.autoMode||prefs.mode===mode)return false;prefs=normalizeSettings({...prefs,mode});clearMouse();keys.clear();cancelBindingCapture();return true;}
function activeKeyMap(){return permittedKeyMap(prefs.keyMaps[prefs.mode],externalViewAllowed);}
function updateKeyHelp(){
 const k=activeKeyMap(),pair=(a,b)=>bindingLabel(k[a])+' / '+bindingLabel(k[b]);
 $('help').textContent=(prefs.mode==='mouse'?'鼠标方向 · ':'')+pair('pitchUp','pitchDown')+' 俯仰 · '+pair('rollLeft','rollRight')+' 横滚 · '+pair('yawLeft','yawRight')+' 偏航 · '+pair('throttleIncrease','throttleDecrease')+' 油门 · '+bindingLabel(k.thermalSwitch)+' 红外 · '+bindingLabel(k.paletteNext)+' 调色板 · '+bindingLabel(k.pause)+' 飞行菜单';
}
function showInputOptions(){for(const mode of ['mouse','keyboard','gamepad'])$(mode+'Options').hidden=prefs.mode!==mode;updateKeyHelp();}
let bindingCapture=null;
function cancelBindingCapture(){bindingCapture=null;$('bindingCapture').hidden=true;}
function renderBindings(){
 const grid=$('keyBindings'),map=activeKeyMap();grid.replaceChildren();
 for(const [action,label] of Object.entries(INPUT_ACTIONS)){
  if(action==='cameraToggle'&&!externalViewAllowed)continue;
  const name=document.createElement('span');name.textContent=label;
  const b=document.createElement('button');b.type='button';b.className='binding-key';b.textContent=bindingLabel(map[action]);b.setAttribute('aria-label',label+'：'+b.textContent);
  b.onclick=()=>{bindingCapture={mode:prefs.mode,action};$('bindingCapture').hidden=false;$('bindingCaptureText').textContent='正在设置：'+label+'。按下键盘按键或组合键'+(prefs.mode==='mouse'?'，也可在下方捕获鼠标键':'')+'。';$('captureMouse').hidden=prefs.mode!=='mouse';$('bindingError').textContent='';$('bindingCapture').scrollIntoView({block:'nearest'});};
  grid.append(name,b);
 }
 $('keyBindingTitle').textContent=prefs.mode==='gamepad'?'遥控器模式 · 辅助键盘':prefs.mode==='mouse'?'鼠标模式 · 键盘 / 鼠标按键':'键盘模式 · 键位映射';updateKeyHelp();
}
function completeBinding(value){
 if(!bindingCapture)return;
 const {mode,action}=bindingCapture;
 if(action==='cameraToggle'&&!externalViewAllowed){cancelBindingCapture();return;}
 const map={...prefs.keyMaps[mode]},other=actionForBinding(permittedKeyMap(map,externalViewAllowed),value);
 // A hidden developer action must not reserve an otherwise usable key.
 if(!externalViewAllowed&&value&&map.cameraToggle===value)map.cameraToggle=null;
 if(other&&other!==action){$('bindingError').textContent='已绑定至 '+INPUT_ACTIONS[other]+'，请先修改或禁用该功能。';return;}
 prefs=normalizeSettings({...prefs,keyMaps:{...prefs.keyMaps,[mode]:{...map,[action]:value}}});
 cancelBindingCapture();renderBindings();applySettings();
}
$('cancelBinding').onclick=cancelBindingCapture;
$('clearBinding').onclick=()=>completeBinding(null);
$('captureMouse').addEventListener('mousedown',e=>{if(!bindingCapture||bindingCapture.mode!=='mouse')return;e.preventDefault();e.stopPropagation();const value=eventBinding(e,'mouse',true);if(value)completeBinding(value);});
$('captureMouse').addEventListener('contextmenu',e=>e.preventDefault());
dialog.addEventListener('keydown',e=>{if(!bindingCapture)return;e.preventDefault();e.stopImmediatePropagation();if(e.repeat)return;const value=eventBinding(e,bindingCapture.mode);if(value)completeBinding(value);},true);
dialog.addEventListener('cancel',e=>{if(bindingCapture){e.preventDefault();cancelBindingCapture();}});
function option(value,label){const o=document.createElement('option');o.value=String(value);o.textContent=label;return o;}
function fillOptions(select,count,prefix,current){select.replaceChildren(option(-1,'禁用'));for(let i=0;i<count;i++)select.append(option(i,`${prefix} ${i}`));select.value=String(current);}
function fillSettings(){
 cancelBindingCapture();$('inputMode').value=prefs.mode;$('autoInputMode').checked=prefs.autoMode;showInputOptions();renderBindings();$('mouseSensitivity').value=String(prefs.mouseSensitivity);$('mouseSensitivityValue').textContent=prefs.mouseSensitivity.toFixed(2)+'×';$('mouseInvertPitch').checked=prefs.mouseInvertPitch;
 const dev=$('controllerDevice'),ids=[...new Set(allPads().map(p=>p.id))];dev.replaceChildren(option('','自动选择'));if(prefs.device&&!ids.includes(prefs.device))ids.push(prefs.device);for(const id of ids)dev.append(option(id,id));dev.value=prefs.device;
 const p=selectedPad();for(const k of ['roll','pitch','yaw']){fillOptions($(k+'Axis'),Math.max(8,p?.axes.length||0,prefs[k].axis+1),'轴',prefs[k].axis);$(k+'Invert').checked=prefs[k].invert;$(k+'Sensitivity').value=String(prefs[k].sensitivity);}
 for(const k of ['throttleUp','throttleDown','thermalToggle','thermalPalette'])fillOptions($(k),Math.max(16,p?.buttons.length||0,prefs[k]+1),'按键',prefs[k]);$('thermalHold').checked=prefs.thermalHold;$('controllerDeadzone').value=String(prefs.deadzone);$('deadzoneValue').textContent=prefs.deadzone.toFixed(2);
}
function applySettings(){const raw={mode:$('inputMode').value,autoMode:$('autoInputMode').checked,keyMaps:prefs.keyMaps,mouseSensitivity:Number($('mouseSensitivity').value),mouseInvertPitch:$('mouseInvertPitch').checked,device:$('controllerDevice').value,deadzone:Number($('controllerDeadzone').value)};for(const k of ['roll','pitch','yaw'])raw[k]={axis:Number($(k+'Axis').value),invert:$(k+'Invert').checked,sensitivity:Number($(k+'Sensitivity').value)};for(const k of ['throttleUp','throttleDown','thermalToggle','thermalPalette'])raw[k]=Number($(k).value);raw.thermalHold=$('thermalHold').checked;prefs=normalizeSettings(raw);clearMouse();keys.clear();try{localStorage.setItem(prefKey,JSON.stringify(prefs));writeText('settingsStatus','已保存');}catch{writeText('settingsStatus','仅本次有效');}showPad();}
function showPad(){
 const changed=syncInputMode();
 if(changed&&dialog.open)fillSettings();else if(changed)showInputOptions();
 if($('overlay').hidden&&!dialog.open&&!document.body.classList.contains('show-diagnostics'))return;
 const p=selectedPad(),label=prefs.mode==='mouse'?'鼠标':prefs.mode==='keyboard'?'键盘':p?'手柄已连接':'未检测到手柄';
 const v=n=>Number.isFinite(n)?n.toFixed(2):'--';
 const raw=p?Array.from(p.axes,(n,i)=>'轴'+i+': '+v(n)).join('  '):'未检测到手柄';
 writeText('pad',label);
 const padStatus=$('padDiagnostic'),state=p?'ready':'waiting';
 if(padStatus.dataset.state!==state)padStatus.dataset.state=state;
 writeText('padDiagnostic',p?'手柄已连接':'未检测到手柄，若使用手柄，请晃动摇杆');
 if(dialog.open&&prefs.mode==='gamepad'){
  writeText('rawAxes',raw);writeText('rawButtons',p?Array.from(p.buttons,(b,i)=>b.value>.1?'键'+i+': '+v(b.value):'').filter(Boolean).join('  ')||'无':'无');
  writeText('mappedAxes',['roll','pitch','yaw'].map((k,i)=>['横滚','俯仰','偏航'][i]+' '+v(readAxis(p,prefs[k],prefs.deadzone))).join('  |  '));
 }
}
$('openSettings').onclick=()=>{keys.clear();clearMouse();fillSettings();showPad();if(!dialog.open)dialog.showModal();};
function inputBlocked(){return document.hidden||flightMenu.open||dialog.open||hudTextDialog.open||hudLayout.active||leavingFlight;}
function closeFlightPanels(){
 keys.clear();clearMouse();hudLayout.cancel();
 for(const d of [flightMenu,dialog,hudTextDialog])if(d.open)d.close();
}
function openFlightMenu(){
 if(!joined||needsRestart||launching||leavingFlight||flightMenu.open)return;
 keys.clear();clearMouse();setFlightExitConfirm(false);flightMenu.showModal();
}
$('flightMenuClose').onclick=()=>flightMenu.close();
$('flightMenuGround').onclick=()=>void openGroundStation('flightMenuStatus');
$('flightMenuControls').onclick=()=>{flightMenu.close();$('openSettings').click();};
$('flightMenuOsd').onclick=()=>{flightMenu.close();keys.clear();clearMouse();$('openHudLayoutMenu').click();};
function setFlightExitConfirm(confirm,moveFocus=false){
 $('flightMenuOptions').hidden=confirm;$('flightMenuConfirm').hidden=!confirm;
 writeText('flightMenuStatus','');
 if(moveFocus)$(confirm?'flightMenuBack':'flightMenuExit').focus();
}
$('flightMenuExit').onclick=()=>setFlightExitConfirm(true,true);
$('flightMenuBack').onclick=()=>setFlightExitConfirm(false,true);
$('flightMenuConfirmExit').onclick=()=>void leaveCurrentFlight();
flightMenu.addEventListener('cancel',e=>{
 e.preventDefault();if(leavingFlight)return;
 if(!$('flightMenuConfirm').hidden)setFlightExitConfirm(false,true);else flightMenu.close();
});
flightMenu.addEventListener('close',()=>{keys.clear();clearMouse();setFlightExitConfirm(false);});
$('openSettingsMenu').onclick=$('openSettings').onclick;
$('settingsForm').addEventListener('change',e=>{if(e.target.id==='inputMode')$('autoInputMode').checked=false;applySettings();if(['inputMode','autoInputMode','controllerDevice'].includes(e.target.id))fillSettings();});
$('controllerDeadzone').addEventListener('input',()=>{$('deadzoneValue').textContent=Number($('controllerDeadzone').value).toFixed(2);});
$('mouseSensitivity').addEventListener('input',()=>{$('mouseSensitivityValue').textContent=Number($('mouseSensitivity').value).toFixed(2)+'×';});
$('resetSettings').onclick=()=>{prefs=normalizeSettings({...DEFAULTS,mode:automaticInputMode(allPads())});fillSettings();applySettings();};
$('closeSettings').onclick=()=>{cancelBindingCapture();applySettings();dialog.close();};
installDialogDismiss(dialog,()=> $('closeSettings').click());
dialog.addEventListener('close',()=>{cancelBindingCapture();keys.clear();});
for(const event of ['gamepadconnected','gamepaddisconnected'])addEventListener(event,()=>{showPad();if(dialog.open)fillSettings();});showPad();updateKeyHelp();setInterval(showPad,160);
function controls(dt){
 const p=prefs.mode==='gamepad'?selectedPad():null;
 const map=activeKeyMap(),axis=(a,b)=>bindingAxis(keys,map,a,b);
 const keyboard={roll:axis('rollRight','rollLeft'),pitch:axis('pitchUp','pitchDown'),yaw:axis('yawRight','yawLeft')};
 const pad=Object.fromEntries(['roll','pitch','yaw'].map(k=>[k,readAxis(p,prefs[k],prefs.deadzone)]));
 const command=mixGameInputs(prefs.mode,keyboard,pad,currentMouse());
 const increment=axis('throttleIncrease','throttleDecrease')+readButton(p,prefs.throttleUp)-readButton(p,prefs.throttleDown);
 throttle=clamp(throttle+increment*dt*.32,0,1);return {...command,throttle};
}
function sampleFlight(dt){
 if(inputBlocked())return {aileron:0,elevator:0,rudder:0,throttle};
 const c=controls(dt);
 // Positive pilot commands mean nose up / right. The model uses down / left.
 return {...c,elevator:-c.elevator,rudder:-c.rudder};
}
function receiveFlight(r,ws){
 if(!joined||leavingFlight||needsRestart)return;
 if(r.hudVersion!==undefined)sentHudVersion=r.hudVersion;
 showHostChange(r.hostChange);scenery.acceptAmbient(r.ambient);acceptCrashes(r);
 syncPeers(r.peers);walkerAvatars?.sync(r.walkers);writeText('net',ws?'实时联机':'同步中');
}
function flightFailed(e){
 if(!joined||needsRestart||sessionEnding)return;
 if(isCrash(e.reason)){
  const p=link?.impact?.state,q=e.lastState;
  showEndScreen(p&&q&&Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<1?p:q);return;
 }
 if(e.status===401){missionUI.invalidateSession(e.code,token);return}
 const id=link.identity;
 if(e.status!==409)void api('/api/civilian/exit',id).catch(()=>{});
 returnToHall(undefined,e.message||'飞行已结束，可以重新起飞。');
}
function network(){
 if(!joined||needsRestart||!link||leavingFlight||launching||sessionEnding)return;
 if(document.hidden)step();
 if(!joined||link.closed)return;
 if(performance.now()-link.lastProgress>3000)writeText('net','网络不稳定，正在重新同步…');
 else if(performance.now()-link.lastReply>2000)writeText('net','等待服务器确认');
 link.send({ambientSeq:scenery.ambientSeq,crashSeq,damageSeq,
   ...(sentHudVersion!==hudVersion?{hudVersion,osd:hudLayout.savedProfile()}:{})});
}
async function leaveCurrentFlight(){
 if(!joined||needsRestart||launching||leavingFlight)return;
 leavingFlight=true;keys.clear();clearMouse();
 for(const id of ['flightMenuClose','flightMenuBack','flightMenuConfirmExit'])$(id).disabled=true;
 writeText('flightMenuStatus','正在退出本次飞行…');
 try{
  const r=await api('/api/civilian/exit',link?.identity??{});
  if(!sessionEnding)returnToHall(r.team,r.team?'已退出本次飞行，仍在队伍中。':'已退出本次飞行。');
 }catch(e){if(!sessionEnding)writeText('flightMenuStatus','未能确认退出，请重试。');}
 finally{
  leavingFlight=false;
  for(const id of ['flightMenuClose','flightMenuBack','flightMenuConfirmExit'])$(id).disabled=false;
 }
}
function returnToHall(teamSnapshot,message=''){
 const mode=flightKind;
 joined=false;needsRestart=false;++netEpoch;flightKind=null;clearInterval(netTimer);netTimer=null;link?.close();
 closeFlightPanels();clearEndScreen();videoPreview.suspend();
 if(teamSnapshot!==undefined)teamMenu.sync(teamSnapshot);
 const team=teamMenu.hasTeam()||(teamSnapshot===undefined&&mode==='team');
 setLobby(true,team?'team':'flight');
 if(message){if(team)teamMenu.memberNotice(message,false,2200);else writeText('message',message);}
}
// End-of-flight presentation: render the last authoritative contact pose once,
// flush accepted video work, then preserve the final displayed frame.
const endFrame=$('endFrame'),endNotice=$('endNotice'),endContext=endFrame.getContext('2d'),endWatch=$('endWatch');
let endWatchTimer=null,endWatchReading=false;
function stopEndWatch(){
 clearInterval(endWatchTimer);endWatchTimer=null;endWatch.hidden=true;endWatch.disabled=true;
}
async function checkEndWatch(){
 if(endWatchReading||endNoticeAt===null||endMenu||sessionEnding||!teamMenu.hasTeam())return;
 const ended=endNoticeAt;endWatchReading=true;
 try{
  const r=await api('/api/team');
  if(ended!==endNoticeAt||endMenu||watching)return;
  teamMenu.sync(r.team);
  endWatch.hidden=!r.team?.members.some(member=>!member.self&&member.current);
  endWatch.disabled=endWatch.hidden;
  if(r.watchIntent)applyWatchIntent(r.watchIntent);
 }catch{}finally{endWatchReading=false;}
}
function copyEndFrame(source){
 try{endFrame.width=source.width;endFrame.height=source.height;endContext.drawImage(source,0,0);endFrame.hidden=false;endCapture=false;return true}catch{return false}
}
function showEndScreen(lastState){
 link?.close();
 takeoffMedia.stop();
 needsRestart=true;closeFlightPanels();stopEndWatch();
 $('overlay').hidden=true;teamMenu.show('closed');menuMedia.setVisible(false);document.body.classList.remove('menu-open','live-menu');endNotice.hidden=true;$('endRestart').hidden=true;
 endAt=performance.now();endNoticeAt=null;endMenu=false;endDrain=true;
 // No extrapolation beyond the server's last contact pose, and no new image
 // if the simulated receive link was already interrupted.
 const validPose=lastState&&['x','y','z','qx','qy','qz','qw'].every(k=>Number.isFinite(lastState[k]));
 endCapture=!!validPose&&!document.hidden&&videoPreview.canReceiveFinal();
 if(validPose)restore(lastState,true);
 if(!endCapture)videoPreview.stopReceiving();
 compass.update(rot,0,true);rollHud.update(rot,true);hudVisible=true;
 updateTelemetry(performance.now(),true);
 writeText('net','飞行结束');
}
function openEndMenu(){
 if(endAt===null||endMenu)return;
 endMenu=true;endNotice.hidden=true;$('endRestart').hidden=true;stopEndWatch();
 returnToHall();
}
function updateEndScreen(now){
 if(endAt===null||endMenu||document.hidden)return;
 if(endDrain){
  if(endCapture)return;
  videoPreview.present(now);
  if(!videoPreview.drained())return;
  endDrain=false;const display=$('videoView');
  if(display.hidden||!copyEndFrame(display)){
   // Never substitute a newly rendered raw image for a missing received frame.
   endFrame.width=canvas.width;endFrame.height=canvas.height;endContext.fillStyle='#101010';endContext.fillRect(0,0,endFrame.width,endFrame.height);endFrame.hidden=false;
  }
  videoPreview.suspend();endAt=now;
 }
 if(endNoticeAt===null){
  if(now-endAt<endScreenTiming.message)return;
  endNoticeAt=now;endNotice.hidden=false;$('endRestart').hidden=false;
  if(teamMenu.hasTeam()){void checkEndWatch();endWatchTimer=setInterval(checkEndWatch,850);}
 }
 const left=endCountdown(now-endNoticeAt);
 writeText('endCountdown',left+' 秒');
 if(left===0&&!watchPending)openEndMenu();
}
function clearEndScreen(){
 stopEndWatch();
 if(endAt!==null)videoPreview.restart();
 endAt=null;endCapture=false;endDrain=false;endNoticeAt=null;endMenu=false;endFrame.hidden=true;endNotice.hidden=true;$('endRestart').hidden=true;
}
$('endRestart').onclick=()=>{if(endNoticeAt!==null&&!endMenu)openEndMenu()};
endWatch.onclick=()=>{if(!endWatch.hidden&&!endWatch.disabled)void startSpectating();};
function livePresentation(){return joined&&!needsRestart&&endAt===null&&!document.hidden;}
function showMenuPage(page){
 const overlay=$('overlay');
 overlay.dataset.page=page;
 $('accountPage').hidden=page!=='account';
 $('videoPreflight').hidden=page!=='check';
 $('flightPreparation').hidden=page!=='flight';
 $('leaderboard').hidden=page!=='flight';
 $('message').hidden=page==='team';
 if(page==='flight'){missionUI.renderAccount();void missionUI.refreshRank();}
 if(page!=='team')writeText('menuStage',page==='account'?'账号登录':page==='check'?'系统检测':'飞行准备');
 teamMenu.show(page);
}
// Read-only virtual first-person view. It renders the game locally using
// a teammate's server-owned game pose, independently of their video link.
function spectatorRequest(id){
 const query=new URLSearchParams({pilot:id??'',ambientSeq:String(scenery?.ambientSeq??-1)});
 return api('/api/team/spectate?'+query);
}
function markWatchIntent(key){watchKey=key;try{sessionStorage.setItem('sky.spectate.seen',key);}catch{}}
function applyWatchIntent(intent){
 if(!intent?.key||intent.key===watchKey||joined&&(!needsRestart||endNoticeAt===null)||launching||watchPending)return;
 markWatchIntent(intent.key);
 if(watching)watching.requested=intent.pilot;
 else void startSpectating(intent.pilot);
}
function acceptSpectatorFrame(w,r){
 const target=r.pilot,changed=w.id!==target.id,p=target.pose;
 w.id=target.id;w.lastReply=performance.now();
 w.pilots=r.watchable??[];$('spectatorNext').hidden=w.pilots.length<2;
 const hudKey=JSON.stringify(target.osd??null);
 if(changed||w.hudKey!==hudKey){w.hudKey=hudKey;hudLayout.showRemote(target.osd);}
 w.speed=target.speed;showHostChange(r.hostChange);
 w.targetPosition.set(p.x,p.y,p.z);w.targetRotation.set(p.qx,p.qy,p.qz,p.qw).normalize();
 if(changed){
  w.position.copy(w.targetPosition);w.rotation.copy(w.targetRotation);
  sceneOutput.resetHistory?.();lighting.invalidateShadows();
  writeText('spectatorName','正在观战 · '+target.name);
 }
 scenery.acceptAmbient(r.ambient);compass.setWeather(r.weather);
 peers.sync(r.peers,target.id);walkerAvatars?.sync(r.walkers);
}
async function startSpectating(id){
 const fromEnd=joined&&needsRestart&&endNoticeAt!==null;
 if(joined&&!fromEnd||launching||watchPending||sessionEnding||!teamMenu.hasTeam()||!canEnterWorld(preflightResult))return;
 if(watching){watching.requested=id;return;}
 const epoch=++watchEpoch;watchPending=true;teamMenu.render();
 try{
  const r=await spectatorRequest(id);
  if(epoch!==watchEpoch||sessionEnding)return;
  if(r.watchIntent?.key)markWatchIntent(r.watchIntent.key);
  if(!r.pilot){if(fromEnd){endWatch.hidden=true;endWatch.disabled=true;}else teamMenu.report('目前没有可观战的队友。');return;}
  const makeVector=()=>new THREE.Vector3(),makeRotation=()=>new THREE.Quaternion();
  watching={id:null,position:makeVector(),targetPosition:makeVector(),rotation:makeRotation(),targetRotation:makeRotation(),
   requested:null,pilots:[],hudKey:'',lastHud:-Infinity,busy:false,lastReply:performance.now(),lastDraw:-Infinity};
  if(fromEnd){joined=false;needsRestart=false;++netEpoch;flightKind=null;clearInterval(netTimer);netTimer=null;link?.close();}
  if(thermalView)setThermalView(false);
  if(ownAircraft)ownAircraft.object.visible=false;
  clearEndScreen();setLobby(false);
  document.body.classList.add('spectator-view');$('spectatorBar').hidden=false;
  acceptSpectatorFrame(watching,r);
  clearInterval(watchTimer);watchTimer=setInterval(refreshSpectating,125);
 }catch(e){if(!sessionEnding&&epoch===watchEpoch){if(watching)stopSpectating('未能打开观战。');else teamMenu.report('未能打开观战，请重试。',true);}}
 finally{if(epoch===watchEpoch){watchPending=false;teamMenu.render();}}
}
async function refreshSpectating(){
 const w=watching;
 if(!w||w.busy||document.hidden||sessionEnding)return;
 const requested=w.requested??w.id;w.requested=null;w.busy=true;
 try{
  const r=await spectatorRequest(requested);
  if(watching!==w)return;
  if(!r.pilot){stopSpectating('没有队友仍在飞行。');return;}
  acceptSpectatorFrame(w,r);applyWatchIntent(r.watchIntent);
 }catch(e){
  if(watching===w&&!sessionEnding&&performance.now()-w.lastReply>6500)stopSpectating('观战连接中断。');
 }finally{w.busy=false;}
}
function stopSpectating(message=''){
 if(!watching&&!watchPending)return;
 ++watchEpoch;watchPending=false;watching=null;clearInterval(watchTimer);watchTimer=null;
 document.body.classList.remove('spectator-view');$('spectatorBar').hidden=true;
 hudLayout.showRemote(null);compass.update(rot,0,false);rollHud.update(rot,false);hudVisible=false;
 setLobby(true,teamMenu.hasTeam()?'team':'flight');
 if(message)teamMenu.memberNotice(message,false,2400);
}
$('spectatorExit').onclick=()=>stopSpectating();
function cycleSpectating(){
 const w=watching;if(!w||w.pilots.length<2)return;
 const current=w.requested??w.id,idx=w.pilots.indexOf(current);
 w.requested=w.pilots[(idx+1)%w.pilots.length];
}
$('spectatorNext').onclick=cycleSpectating;
function renderSpectating(now){
 const w=watching,dt=Math.min(.08,(now-last)/1000);last=now;
 if(!w||document.hidden||now-w.lastDraw<1000/renderLimit)return;
 w.lastDraw=now;
 const alpha=1-Math.exp(-dt*22);
 w.position.lerp(w.targetPosition,alpha);w.rotation.slerp(w.targetRotation,alpha);
 camera.position.copy(w.position);camera.quaternion.copy(w.rotation);
 if(now-w.lastHud>=HUD_INTERVAL_MS){
  const hudDt=Math.min(.25,Math.max(0,(now-w.lastHud)/1000));w.lastHud=now;
  compass.update(w.rotation,hudDt,true);rollHud.update(w.rotation,true);
  writeText('telemetry',(Number.isFinite(w.speed)?Math.round(w.speed*3.6)+' km/h':'—')+'  |  '+Math.round(w.position.y)+' m');
  updateThermalOsd(now,false);
 }
 const epoch=worldClock(now);
 lighting.update(epoch,now/1000);scenery.update(camera,now/1000,epoch);lighting.register();
 peers.update(dt);walkerAvatars?.update(dt);
 sceneOutput.setGrade(balance.settings(grade.settings()),now);
 sceneOutput.render(scene,camera);
}
const menuMotion=()=>!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
const uiWait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const motionWait=ms=>uiWait(menuMotion()?ms:0);
const perfStages={},perfLongFrames=[],perfEvents=[],browserTasks=[];let frameStages={},previousFrameState=null,lastPerfFrame=null,firstWarmPosition=null,warmTiles=-1;
function recordStage(name,ms){const p=perfStages[name]??={count:0,total:0,max:0};p.count++;p.total+=ms;p.max=Math.max(p.max,ms);frameStages[name]=(frameStages[name]??0)+ms;}
function timedStage(name,fn){const start=performance.now();try{return fn();}finally{recordStage(name,performance.now()-start);}}
function perfEvent(type){perfEvents.push({type,at:Math.round(performance.now()),hidden:document.hidden});if(perfEvents.length>80)perfEvents.shift();lastPerfFrame=null;previousFrameState=null;}
try{if(PerformanceObserver.supportedEntryTypes?.includes('longtask'))new PerformanceObserver(list=>{for(const e of list.getEntries()){browserTasks.push({at:Math.round(e.startTime),ms:Math.round(e.duration)});if(browserTasks.length>120)browserTasks.shift();}}).observe({type:'longtask',buffered:false});}catch{}
addEventListener('blur',()=>perfEvent('blur'));addEventListener('focus',()=>perfEvent('focus'));document.addEventListener('visibilitychange',()=>perfEvent('visibilitychange'));
function performanceReport(){return {gpu:gpuProfiler?.report(),events:perfEvents.slice(),browserTasks:browserTasks.slice(),stages:Object.fromEntries(Object.entries(perfStages).map(([name,p])=>[name,{count:p.count,mean:+(p.total/p.count).toFixed(2),max:+p.max.toFixed(2)}])),longFrames:perfLongFrames.slice(),scenery:scenery?.stats(),video:videoPreview.signalStatus()};}
globalThis.skyPerformance={report:performanceReport,reset(){for(const k of Object.keys(perfStages))delete perfStages[k];perfLongFrames.length=0;perfEvents.length=0;browserTasks.length=0;lastPerfFrame=null;previousFrameState=null;frameStages={};}};
function nextPaint(){return new Promise(resolve=>{let frame;const timer=setTimeout(()=>{cancelAnimationFrame(frame);resolve();},100);frame=requestAnimationFrame(()=>{clearTimeout(timer);setTimeout(resolve,0);});});}
async function prepareScene({initial=false}={}){
 if(preparingScene)return;
 preparingScene=true;
 const deadline=performance.now()+(initial?18000:10000);
 const original=camera.quaternion.clone();let pausedForSweep=false;
 try{
  await ownAircraft.ready;
  // Set the real sun before compilation/PMREM generation, and drain the local tile queue.
  let s=scenery.stats();
  do{
   const now=performance.now();lighting.update(worldClock(now),now/1000);scenery.update(camera,now/1000,worldClock(now));s=scenery.stats();
   if(initial)writeText('videoCheckStatus','正在准备场景… '+(s.tiles??0)+' 瓦片 · '+(s.pending??0)+' 待加载');
   else launchProgress(52,'正在准备场景…');
   if((s.pending??0)===0&&s.trafficReady!==false)break;
   if(!initial&&s.requiredReady===s.required&&s.trafficReady!==false&&(s.active??0)===0)break;
   await uiWait(125);
  }while(performance.now()<deadline&&!document.hidden);
  const at=camera.position.clone(),changed=!firstWarmPosition||firstWarmPosition.distanceTo(at)>100||warmTiles!==(s.tiles??0)||(s.pending??0)>0;
  if(initial||changed){
   scenery.setLoadingPaused(true);pausedForSweep=true;
   lighting.register();try{await renderer.compileAsync?.(scene,camera);}catch(e){console.warn('Shader warm-up skipped',e);}
   // Temporarily rotate only the presentation camera; no server pose or flight state is changed.
   // Four full-resolution views warm terrain, buildings, reflections, shadows and postprocessing.
   const yaw=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0);
   for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5,0]){
    if(document.hidden)break;
    await nextPaint();
    camera.quaternion.copy(yaw.setFromAxisAngle(up,angle)).multiply(original);camera.updateMatrixWorld(true);
    try{lighting.invalidateShadows();const now=performance.now();lighting.update(worldClock(now),now/1000);scenery.update(camera,now/1000,worldClock(now));lighting.register();sceneOutput.setGrade(balance.settings(grade.settings()),now);timedStage('warmRender',()=>sceneOutput.render(scene,camera));}
    finally{camera.quaternion.copy(original);camera.updateMatrixWorld(true);}
   }
   firstWarmPosition=at;warmTiles=scenery.stats().tiles??0;
  }
  if((scenery.stats().pending??0)>0)console.info('Scene warm-up bounded; remaining tiles will stream normally',scenery.stats().pending);
 }finally{camera.quaternion.copy(original);camera.updateMatrixWorld(true);if(pausedForSweep)scenery.setLoadingPaused(false);preparingScene=false;}
}
async function switchToFlightMenu(){if(menuSwitching||launching)return;menuSwitching=true;const o=$('overlay');o.dataset.switching='true';o.classList.remove('menu-enter');o.classList.add('menu-leaving');try{await motionWait(240);if(!canEnterWorld(preflightResult)||preflightBusy)return;showMenuPage('flight');writeText('flightPageTitle','飞行准备');writeText('join','单人起飞');writeText('message','');}finally{o.classList.remove('menu-leaving');o.classList.add('menu-enter');delete o.dataset.switching;menuSwitching=false;teamMenu.render();}}
function setLobby(visible,page){
 keys.clear();clearMouse();const o=$('overlay');o.hidden=!visible;
 menuMedia.setVisible(visible);
 if(visible){
  if(!launching)takeoffMedia.stop();
  o.classList.remove('menu-leaving');o.classList.add('menu-enter');
  if(page)showMenuPage(page);
 }else teamMenu.show('closed');
 document.body.classList.toggle('menu-open',visible);
 if(livePresentation())videoPreview.resume();else if(!endDrain)videoPreview.suspend();
}
async function setTutorialLink(){
 let brave=false;try{brave=!!(await navigator.brave?.isBrave?.());}catch{}
 $('videoCheckHelp').href=tutorialPath(navigator.userAgent,brave);
}
function showPreflightFailure(){
 preflightResult=null;
 showMenuPage('check');$('enterWorld').hidden=true;$('enterWorld').disabled=true;
 $('join').disabled=true;
 showPreflightGuidance(false);
 $('videoCheckStatus').dataset.result='fail';
 writeText('videoCheckStatus','性能测试未通过');
}
async function checkVideoBeforeJoin(){
 if(joined||preflightBusy||menuSwitching||launching||!missionUI.admitted())return;
 if(!preflightReady){location.reload();return;}
 preflightBusy=true;preflightResult=null;$('join').disabled=true;$('videoCheckRetry').disabled=true;
 showMenuPage('check');$('videoCheckHelp').hidden=true;$('videoCheckHint').hidden=true;$('videoResizeHint').hidden=true;$('enterWorld').hidden=true;$('enterWorld').disabled=true;
 $('videoCheckStatus').dataset.result='pending';
 writeText('videoCheckStatus','性能测试中…');
 try{
  await setTutorialLink();
  const settings=presentation.video;
  const result=await runVideoPreflight({w:canvas.width,h:canvas.height,settings,fps:renderLimit,renderer});
  if(!canEnterWorld(result)||JSON.stringify(settings)!==JSON.stringify(presentation.video)){rememberPreflightFailureCount(preflightFailures+1);showPreflightFailure();return;}
  const s=result.sample;
  videoPreview.setLocalProfile({width:s.width,height:s.height,requireAvc:true,fixedBaseline:true});
  rememberPreflightFailureCount(0);showPreflightGuidance(true);
  preflightResult=result;
  await prepareScene({initial:true});
  $('videoCheckStatus').dataset.result='pass';
  writeText('videoCheckStatus','性能测试通过');$('enterWorld').hidden=false;$('enterWorld').disabled=false;
 }catch(e){console.error(e);rememberPreflightFailureCount(preflightFailures+1);showPreflightFailure();}
 finally{preflightBusy=false;$('join').disabled=!canEnterWorld(preflightResult);$('videoCheckRetry').disabled=false;}
}
$('videoCheckRetry').onclick=checkVideoBeforeJoin;
$('enterWorld').onclick=()=>{if(!canEnterWorld(preflightResult)||preflightBusy)return;switchToFlightMenu();};
// Never silently switch an admitted player to the non-AVC preview.
function stopForVideoFailure(){
 if(!joined)return;
 const oldToken=token,failure=videoPreview.signalStatus().lastFailure;
 returnToHall();preflightReady=false;showPreflightFailure();$('videoCheckRetry').disabled=false;
 writeText('videoCheckStatus','视频处理失败，请重新检测');if(failure)console.error('Video processing failed',failure);
 writeText('net','视频处理不可用');
 if(oldToken)fetch('/api/civilian/exit',{method:'POST',headers:{Authorization:'Bearer '+oldToken,'X-Sky-World':worldRevision},body:JSON.stringify(link?.identity??{}),keepalive:true}).catch(()=>{});
}
function paintLaunchEnvironment(now){
 const viewTime=worldViewClock.read(now);
 writeText('launchWorldTime',worldClockLabel(viewTime?.epochMs,true));
 writeText('launchWeather',visualWeatherLabel(viewTime?.visualWeather));
}
function launchProgress(value,message){$('launchFill').style.width=value+'%';$('launchProgress').setAttribute('aria-valuenow',String(value));writeText('launchStatus',message);}
async function waitForVideoFrame(){
 const until=performance.now()+8000,startSerial=videoPreview.signalStatus().presentSerial;
 while(performance.now()<until){
  if(!joined||needsRestart||endAt!==null||videoPreview.stats().mode==='failed')return false;
  const signal=videoPreview.signalStatus();if(signal.hasFrame&&signal.mode==='avc'&&signal.presentSerial-startSerial>=5&&(signal.displayHold??Infinity)<200)return true;
  await uiWait(35);
 }
 return false;
}
function canLaunchNow(){return !joined&&!watching&&!watchPending&&!launching&&!menuSwitching&&canEnterWorld(preflightResult)&&!preflightBusy&&missionUI.ready()&&!missionUI.busy();}
async function launchFlight(mode){
 const page=$('overlay').dataset.page;
 if(!canLaunchNow()||teamMenu.busy()||(mode==='team'?page!=='team'||!teamMenu.ready():page!=='flight'||!teamMenu.soloAllowed()))return;
 launching=true;launchStarted=false;const o=$('overlay'),loader=$('flightLoading'),button=$(mode==='team'?'teamLaunch':'join');
 const wantsFilm=true;
 button.disabled=true;o.inert=true;o.classList.remove('menu-enter');o.classList.add('menu-leaving');
 let ok=false,reason='',film=false,tail=false,environmentTimer=null;
 try{
  // Start on the actual takeoff click so the browser can authorize sound.
  loader.classList.remove('launch-reveal','cinematic','cinematic-ready','signal-transfer');
  if(wantsFilm){loader.classList.add('cinematic');loader.hidden=false;launchProgress(12,'正在准备飞行…');}
  const playback=wantsFilm?takeoffMedia.start():Promise.resolve(false);
  // Refresh without delaying video playback or adding an extra dependency to admission.
  void syncClock().catch(()=>{});
  paintLaunchEnvironment(performance.now());
  environmentTimer=setInterval(()=>paintLaunchEnvironment(performance.now()),70);
  const musicFade=menuMedia.fadeTo(0,menuMotion()?650:0);
  await motionWait(240);
  loader.hidden=false;launchProgress(12,'正在准备飞行…');
  film=await playback;
  if(!film)loader.classList.remove('cinematic');
  await musicFade;
  // Prepare the flight while the film plays: the server holds the aircraft still until the first
  // control step after the reveal, so rendering, shader compiles and the codec all warm up behind the film.
  launchProgress(32,'正在建立连接…');
  await beginFlight(mode,wantsFilm);
  // Do not advance the client's network step loop until the view is revealed.
  // Both engines wait for the first post-reveal control sample.
  if(wantsFilm){videoPreview.suspend();try{await prepareScene();}finally{if(livePresentation())videoPreview.resume();}}
  launchProgress(72,'正在等待稳定视频画面…');
  const filmWait=film?takeoffMedia.waitUntil(TAKEOFF_MIN_SECONDS):Promise.resolve(true);
  let frameReady=await waitForVideoFrame();
  if(!frameReady&&livePresentation()){launchProgress(78,'正在重新初始化视频…');videoPreview.restart();frameReady=await waitForVideoFrame();}
  const filmReady=await filmWait;
  if(!frameReady){const failure=videoPreview.signalStatus().lastFailure;throw Error('视频画面初始化失败，请重试起飞'+(failure?'：'+failure.reason:''));}
  if(!filmReady)throw Error('起飞视频播放中断，请重试');
  launchProgress(100,'准备完成');if(film)loader.classList.add('cinematic-ready');
  if(!film)await motionWait(130);
  // Only reveal a ready live frame after the required real media playback time.
  // Do not rewind an ended film before the compositor captures its final image.
  // Hold the aircraft and prevent new heavy scene commits until the transfer is over.
  transferActive=true;scenery.setLoadingPaused(true);
  if(film&&menuMotion()){
   // Keep the film visible until the compositor has drawn its first frame.
   const transfer=takeoffTransition.play();
   if(!$('takeoffTransition').hidden){loader.classList.add('signal-transfer');await transfer;}
   else{loader.classList.add('launch-reveal');await motionWait(440);}
  }else{loader.classList.add('launch-reveal');await motionWait(440);}
  if(film&&!$('takeoffVideo').ended){takeoffMedia.fadeTail();tail=true;}
  transferActive=false;scenery.setLoadingPaused(false);launchStarted=true;ok=true;
 }catch(e){reason=String(e.message||e);console.error(e);}
 finally{
  clearInterval(environmentTimer);transferActive=false;scenery?.setLoadingPaused(false);loader.hidden=true;takeoffTransition.stop();loader.classList.remove('launch-reveal','cinematic','cinematic-ready','signal-transfer');o.classList.remove('menu-leaving');o.inert=false;launching=false;launchStarted=false;
  if(!ok||!tail)takeoffMedia.stop();
  if(!ok&&!sessionEnding&&!(joined&&endAt!==null&&!endMenu)){
   if(joined){
    let snapshot;try{snapshot=(await api('/api/civilian/exit',link?.identity??{})).team;}catch{}
    if(!sessionEnding)returnToHall(snapshot);
   }else{
    setLobby(true);
    if(!canEnterWorld(preflightResult))showPreflightFailure();
   }
   if(mode==='team'){teamMenu.memberNotice(reason||'起飞失败，请重试。',true);teamMenu.report(reason||'起飞失败，请重试。',true);}
   else writeText('message',reason||'起飞失败，请重试。');
   void teamMenu.refresh();
  }
  if(mode==='solo')button.disabled=!canEnterWorld(preflightResult);
  teamMenu.render();
 }
}
$('join').onclick=()=>launchFlight('solo');
function handleAction(action,repeat=false){
 if(!action||repeat)return;
 if(action==='pause'){if(endNoticeAt!==null)openEndMenu();else openFlightMenu();return;}
 if(action==='restart'){if(endNoticeAt!==null)openEndMenu();return;}
 if(endAt!==null||needsRestart||inputBlocked())return;
 if(action==='cameraToggle'){
  if(!externalViewAllowed)return;
  externalView=!externalView;cameraPose();sceneOutput.resetHistory?.();return;
 }
 if(action==='thermalSwitch'){setThermalView(!thermalView);return;}
 if(action==='paletteNext'&&thermalView){sceneOutput.cycleThermalPalette();lastThermalOsd=-Infinity;}
}
function canUseBindings(){return joined&&!teamMenu.active()&&!launching&&!menuSwitching&&!inputBlocked();}
function pressBinding(binding,repeat=false){
 const action=actionForBinding(activeKeyMap(),binding);if(!action)return false;
 if(HOLD_ACTIONS.includes(action)){if(!needsRestart&&!repeat)keys.add(binding);}else handleAction(action,repeat);
 return true;
}
addEventListener('keydown',e=>{
 if(watching||watchPending){
  if(e.code==='Escape'&&!e.repeat){e.preventDefault();if(watching)stopSpectating();else{++watchEpoch;watchPending=false;teamMenu.render();}}
  else if(e.code==='KeyN'&&!e.repeat&&watching){e.preventDefault();cycleSpectating();}
  return;
 }
 if(e.code==='KeyO'&&!e.repeat&&endNoticeAt!==null&&!endWatch.hidden&&!endWatch.disabled){
  e.preventDefault();void startSpectating();return;
 }
 if(launching||menuSwitching||missionUI.busy()||hudTextDialog.open)return;
 if(teamMenu.active()){
  if(e.code==='Escape'&&!e.isComposing){e.preventDefault();if(!e.repeat)teamMenu.back();}
  return;
 }
 if(hudLayout.active){if(e.code==='Escape'){e.preventDefault();hudLayout.cancel();}return;}
 if(!canUseBindings()||['INPUT','SELECT','TEXTAREA'].includes(e.target?.tagName))return;
 if(pressBinding(eventBinding(e,prefs.mode),e.repeat))e.preventDefault();
});
addEventListener('keyup',e=>releaseBinding(keys,e.code));
addEventListener('mousedown',e=>{
 if(prefs.mode!=='mouse'||!canUseBindings())return;
 const binding=eventBinding(e,'mouse',true);
 if(e.target!==canvas)return;
 if(pressBinding(binding))e.preventDefault();
});
addEventListener('pointerup',e=>{if(e.pointerType==='mouse')releaseBinding(keys,'Mouse'+e.button);});
addEventListener('mouseup',e=>releaseBinding(keys,'Mouse'+e.button));
addEventListener('pointercancel',()=>{for(const k of keys)if(k.split('+').at(-1).startsWith('Mouse'))keys.delete(k);});
addEventListener('contextmenu',e=>{if(prefs.mode==='mouse'&&canUseBindings()&&(e.target===canvas||e.target===$('overlay'))&&Object.values(activeKeyMap()).some(k=>k?.endsWith('Mouse2')))e.preventDefault();});
addEventListener('blur',()=>{keys.clear();clearMouse()});document.addEventListener('visibilitychange',()=>{keys.clear();clearMouse();teamPresence();if(document.hidden){if(endCapture){endCapture=false;videoPreview.stopReceiving();}if(!endDrain)videoPreview.suspend();if(joined)network();}else{if(livePresentation())videoPreview.resume();syncPresentation().catch(()=>{});if(joined)network();}});
addEventListener('pageshow',e=>{if(e.persisted)teamPresence();});
addEventListener('pagehide',e=>{
 if(e.persisted)return;
 link?.close();takeoffMedia.stop();videoPreview.dispose();
 teamPresence(true);
 // Existing solo cleanup still works. A team browser's brief disappearance is
 // only a hint, so a refresh or delayed request cannot disband its room.
 if(joined&&token&&!teamMenu.hasTeam())fetch('/api/leave',{method:'POST',headers:{Authorization:'Bearer '+token,'X-Sky-World':worldRevision},body:JSON.stringify(link?.identity??{}),keepalive:true}).catch(()=>{});
});
function dead(x){return !Number.isFinite(x)||Math.abs(x)<.13?0:clamp(x,-1,1);}
// The camera follows the local JSBSim state. No flight-control feedback or network interpolation.
function step(){
 if(!joined||!link||link.closed||launching||needsRestart)return;
 try{
  const state=link.advance(performance.now(),sampleFlight);
  if(!state)return;
  restore(state,true);
  compass.setWeather(link.engine.weather);
 }catch(e){console.error(e);link.fail({message:'本地飞行模拟出错，请重新起飞。'})}
}
let last=performance.now(),lastDraw=0,frames=0,lastFps=last,fps=0,lastTelemetry=-Infinity,measuringFps=false;
// LWIR actions use configurable bindings (default T, Shift+T).
let thermalView=false,lastThermalOsd=-Infinity,thermalHintTimer=null,padThermalToggle=false,padThermalPalette=false;
const THERMAL_BARS={whitehot:'linear-gradient(to top,#000,#fff)',blackhot:'linear-gradient(to top,#fff,#000)',ironbow:'linear-gradient(to top,#000,#1a005c 20%,#9e0d66 40%,#f2571a 60%,#ffcc26 80%,#fff)',rainbow:'linear-gradient(to top,#000073,#008cf2 20%,#1ad959 40%,#f2eb1a 60%,#f2590d 80%,#d90000)'};
function thermalHint(text){writeText('thermalHint',text);$('thermalHint').hidden=false;clearTimeout(thermalHintTimer);thermalHintTimer=setTimeout(()=>{$('thermalHint').hidden=true;},1600);}
function setThermalView(on,{quiet=false}={}){
 if(on===thermalView||!sceneOutput||!lighting)return;
 if(on&&!sceneOutput.thermalSupported){if(!quiet)thermalHint('当前设备不支持红外画面');return;}
 lighting.setThermal(on);
 if(!sceneOutput.setThermal(on,thermalClimate(worldClock(performance.now())).airC)){lighting.setThermal(false);if(!quiet)thermalHint('红外画面初始化失败');return;}
 thermalView=on;document.body.classList.toggle('thermal-view',on);lastThermalOsd=-Infinity;if(!quiet)thermalHint(on?'LWIR 长波红外':'可见光');
}
function updateThermalOsd(now,show){
 // Shown in LWIR, or while the OSD editor is open so the widgets can be placed; each one is optional.
 const on=hudLayout.active||(show&&thermalView),el=hudLayout.elements,scale=on&&el.thermalScale!==false,spot=on&&el.thermalSpot!==false;
 if($('thermalOsd').hidden===scale)$('thermalOsd').hidden=!scale;
 if($('thermalSpot').hidden===spot)$('thermalSpot').hidden=!spot;
 if(!(scale||spot)||now-lastThermalOsd<250)return;lastThermalOsd=now;
 const info=sceneOutput.thermalInfo();if(!info)return;
 const t=v=>Number.isFinite(v)?v.toFixed(1)+'°C':'--';
 writeText('thermalPaletteLabel',info.label);writeText('thermalHi',t(info.hiC));writeText('thermalLo',t(info.loC));writeText('thermalSpotValue',t(info.spotC));
 const bar=THERMAL_BARS[info.palette];if($('thermalBar').dataset.palette!==info.palette){$('thermalBar').dataset.palette=info.palette;$('thermalBar').style.background=bar;}
}
// Gamepad LWIR buttons: a press toggles; with thermalHold the button/switch position is the state.
function pollThermalButtons(){
 const p=prefs.mode==='gamepad'&&livePresentation()&&!inputBlocked()&&!launching?selectedPad():null;
 const t=buttonDown(p,prefs.thermalToggle),c=buttonDown(p,prefs.thermalPalette);
 if(p){
  if(prefs.thermalHold){if(t!==padThermalToggle)setThermalView(t);}
  else if(t&&!padThermalToggle)setThermalView(!thermalView);
  if(c&&!padThermalPalette&&thermalView){sceneOutput.cycleThermalPalette();lastThermalOsd=-Infinity;}
 }
 padThermalToggle=t;padThermalPalette=c;
}
// While a menu is open after the performance test, keep streaming the world around the camera and
// compile any new shader programs in parallel, so the first seconds of flight do not have to.
let lastWarm=-Infinity,lastWarmCompile=-Infinity,warmCompiling=false;
function warmWorld(now){
 if(!scenery||!canEnterWorld(preflightResult)||preflightBusy||preparingScene||transferActive||document.hidden||now-lastWarm<120)return;
 lastWarm=now;lighting.update(worldClock(now),now/1000);scenery.update(camera,now/1000,worldClock(now));
 if(!warmCompiling&&now-lastWarmCompile>=1500&&renderer.compileAsync){
  lastWarmCompile=now;warmCompiling=true;lighting.register();
  renderer.compileAsync(scene,camera).catch(e=>console.warn('Shader warm-up skipped',e)).finally(()=>{warmCompiling=false;});
 }
}
function updateTelemetry(now,ended=false){
 lastTelemetry=now;
 writeText('telemetry',`${Math.round(flight.speed*3.6)} km/h  |  ${Math.round(pos.y)} m`);
 writeText('stationDistance',formatFlightDistance(pos,gameVideoQuality?.station));
 const signal=videoPreview.signalStatus(performance.now()),lq=linkQualityDisplay(signal,ended);
 writeText('linkQualityText',lq.text);
 $('linkQualityBars').dataset.level=String(lq.bars);
 const renderRate=measuringFps&&fps>0?fps.toFixed(1):'—',videoRate=signal.hasFrame&&Number.isFinite(signal.fps)?signal.fps.toFixed(1):'—',frameAge=signal.hasFrame&&Number.isFinite(signal.frameAge)?Math.round(signal.frameAge):'—';
 writeText('performanceReadout',`渲染 ${renderRate} FPS · 视频 ${videoRate} FPS · 帧龄 ${frameAge} ms`);
 if(document.body.classList.contains('show-diagnostics'))writeText('linkTelemetry',formatSignalTelemetry({...signal,renderFps:fps}));
}
function loop(now){requestAnimationFrame(loop);if(watching){renderSpectating(now);return;}if(preparingScene||transferActive){last=now;lastPerfFrame=null;return;}if(livePresentation()&&lastPerfFrame!==null&&now-lastPerfFrame>50){perfLongFrames.push({at:Math.round(now),ms:Math.round(now-lastPerfFrame),pending:scenery.stats().pending??0,previous:previousFrameState,stages:Object.fromEntries(Object.entries(frameStages).map(([k,v])=>[k,Math.round(v*10)/10])),hidden:document.hidden,focused:document.hasFocus()});if(perfLongFrames.length>120)perfLongFrames.shift();}frameStages={};lastPerfFrame=livePresentation()?now:null;let dt=Math.min(.08,(now-last)/1000);last=now;if(livePresentation())step();if(livePresentation()&&presentation.video.linkMode==='dynamic'&&gameVideoQuality)videoPreview.updateQuality(gameVideoQuality.sample(now,pos,flight,presentation.video));const showHud=hudLayout.active||endAt!==null||livePresentation();if(showHud!==hudVisible||(showHud&&endAt===null&&now-lastHud>=HUD_INTERVAL_MS)){const hudDt=Math.min(.25,Math.max(0,(now-lastHud)/1000));lastHud=now;hudVisible=showHud;compass.update(rot,hudDt,showHud);rollHud.update(rot,showHud);}updateEndScreen(now);updateThermalOsd(now,showHud);pollThermalButtons();if(!livePresentation()&&!endCapture)warmWorld(now);if(!livePresentation()){measuringFps=false;frames=0;fps=0;lastFps=now;if(!endCapture)return;}else if(!measuringFps){measuringFps=true;frames=0;fps=0;lastFps=now;}peers?.update(dt);ownAircraft?.update(dt,0,flight.power??throttle);walkerAvatars?.update(dt);if((endCapture||livePresentation())&&now-lastDraw>=1000/renderLimit){lastDraw=now-(now-lastDraw)%(1000/renderLimit);const epoch=worldClock(now),light=timedStage('lighting',()=>lighting.update(epoch,now/1000));timedStage('sceneryUpdate',()=>scenery.update(camera,now/1000,epoch));if(crashFx)timedStage('crashFx',()=>crashFx.update(camera,now));if(destruction)timedStage('destruction',()=>destruction.update(now,camera));timedStage('materialRegister',()=>lighting.register());$('worldClock').textContent=worldTimeLabel(light.hour)+' 世界时间 · UTC+2'+(clockMode==='frozen'?' · 已固定':'');if(new URLSearchParams(location.search).get('lighting')==='1')$('worldClock').textContent+=' · '+sceneOutput.mode+' · 日照 '+light.elevation.toFixed(1)+'° · 阴影 '+lighting.shadowMaps()+'/3';if(thermalView)sceneOutput.setThermalAir(lighting.thermalClimate?.airC);sceneOutput.setGrade(balance.settings(grade.settings()),now);gpuProfiler?.poll();gpuProfiler?.begin();try{timedStage('renderSubmit',()=>sceneOutput.render(scene,camera));}finally{gpuProfiler?.end();}scenery.setFrameCost(frameStages.renderSubmit??0);previousFrameState={at:Math.round(now),heading:flight.heading,thermal:thermalView,triangles:(sceneOutput.stats??renderer.info.render).triangles,calls:(sceneOutput.stats??renderer.info.render).calls,programs:renderer.info.programs?.length??null,gpu:gpuProfiler?.report()};if(endCapture){endCapture=false;timedStage('videoCapture',()=>videoPreview.captureFinal(performance.now()));}else if(endAt===null)timedStage('videoCapture',()=>videoPreview.capture(performance.now()));if(sceneOutput.gradeSupported&&!thermalView)timedStage('imageBalance',()=>balance.sample(grade.settings(),now));if(livePresentation())frames++;}if(livePresentation())timedStage('videoPresent',()=>videoPreview.present(now));if(livePresentation()&&!launching&&(videoPreview.stats().mode==='failed'||!presentation.video.enabled)){stopForVideoFailure();return;}const fpsSample=livePresentation()&&now-lastFps>=1000;if(fpsSample){fps=frames*1000/(now-lastFps);frames=0;lastFps=now;}if(livePresentation()&&now-lastTelemetry>=250)updateTelemetry(now);if(fpsSample&&document.body.classList.contains('show-diagnostics')){$('renderstats').textContent=`${renderer.domElement.width} × ${renderer.domElement.height} | ${(sceneOutput.stats??renderer.info.render).triangles.toLocaleString()} 三角面 | ${(sceneOutput.stats??renderer.info.render).calls} 绘制 | ${scenery.stats().near} 树木${scenery.stats().tiles!==undefined?' | '+scenery.stats().tiles+' 瓦片 · '+scenery.stats().pending+' 排队 · '+scenery.stats().failures+' 错误 · '+(scenery.stats().hamlets??0)+' 村落':''}`;const vs=videoPreview.stats();$('videoDiagnostics').textContent=vs.mode==='avc'||vs.mode==='approx'?`${vs.fps.toFixed(1)} 视频帧/秒 | ${vs.age.toFixed(0)} 毫秒画面延迟 | ${vs.mode==='avc'?vs.decodeAge.toFixed(0)+' 毫秒解码延迟 | ':''}${vs.discarded+(vs.workerDrops??0)} 丢帧/周期 | ${(vs.intervalMs??0).toFixed(1)} 毫秒帧间隔${vs.mode==='avc'?' | 编码 '+(vs.encodeMs??0).toFixed(1)+' 毫秒 / 解码 '+(vs.decodeMs??0).toFixed(1)+' ms':''}`:'视频：'+({avc:'编码',approx:'预览',raw:'原始',starting:'启动中',suspended:'已暂停'}[vs.mode]||'未知');if(vs.gameQuality!==null&&vs.linkMode==='dynamic')$('videoDiagnostics').textContent+=' | 游戏画质 '+Math.round(vs.gameQuality*100)+'%';$('renderstats').textContent+=' | 长帧 '+perfLongFrames.length+' · 渲染提交峰值 '+Math.round(perfStages.renderSubmit?.max??0)+' ms';$('gradeStatus').textContent=sceneOutput.gradeSupported?'画面调色：'+(grade.settings().enabled?'开启':'关闭'):'直接渲染';}}
if(leaseCredential)teamPresence(false,leaseCredential);
$('resourceGate')?.remove();
$('startGame').disabled=$('startGame').hidden=false;
if(sessionExitNotice())menuMedia.reopenAccount();
await menuMedia.waitForEntry();
try{const health=await api('/api/health',undefined,false);worldRevision=health.world.revision;externalViewAllowed=health.externalViewAllowed===true;externalView=false;if(dialog.open)fillSettings();showMenuPage('account');writeText('message','');await missionUI.restore();await missionUI.waitForAdmission();showMenuPage('check');writeText('videoCheckStatus','正在加载场景…');setInterval(()=>missionUI.poll(),1000);void missionUI.poll();compass.setWeather(health.weather);await syncPresentation();if(document.hidden)videoPreview.suspend();setInterval(()=>syncPresentation().catch(()=>{}),5000);await syncClock();setInterval(()=>syncClock().catch(()=>{}),5000);initWorld(health.world);await Promise.all([scenery.ready,prepareContact(health.world)]);lighting.register();try{await renderer.compileAsync?.(scene,camera);}catch(e){console.warn('Shader warm-up skipped',e);}writeText('message','');preflightReady=true;requestAnimationFrame(loop);await checkVideoBeforeJoin();}catch(e){$('join').disabled=true;writeText('message',String(e.message||e).startsWith('Building assets ')?'建筑资产加载失败：'+e.message:'加载失败，请刷新重试；如图形初始化失败，请检查浏览器硬件加速。');if(!missionUI.admitted()){showMenuPage('account');writeText('accountStatus','连接失败，请刷新页面重试。');}else{await setTutorialLink();showPreflightFailure();$('videoCheckRetry').disabled=false;}console.error(e);}
