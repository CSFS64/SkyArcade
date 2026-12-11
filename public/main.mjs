import * as THREE from '/vendor/three.module.js';
import {height,shade} from './terrain.mjs';
import {decorate} from './scenery.mjs';
import {HAZE_COLOR,rangeDensity} from './atmosphere.mjs';
import {makeVisualLighting,makeSceneOutput} from './visual-lighting.mjs';
import {clockFromSample,worldTimeLabel} from './world-light.mjs';
import {DEFAULTS,normalizeSettings,readAxis,readButton,choosePad,mouseAxes,mixGameInputs} from './controller.mjs';
import {makeVideoPreview,normalizePresentation,makeImageBalance} from './video-preview.mjs';
import {endScreenTiming,endCountdown} from './game-end.mjs';
import {makeCompass,makeRollIndicator,installHudTextSettings,installHudLayoutEditor,HUD_INTERVAL_MS} from './hud-compass.mjs';
const $=id=>document.getElementById(id), canvas=$('view'), keys=new Set();
const compass=makeCompass($('hudCompass')),rollHud=makeRollIndicator($('hudRoll')),hudTextDialog=installHudTextSettings(rollHud),hudLayout=installHudLayoutEditor();
let lastHud=-Infinity,hudVisible=false;
const renderLimit=Number(new URLSearchParams(location.search).get('fps'))===60?60:30;
const videoPreview=makeVideoPreview(canvas,$('videoView'),renderLimit),balance=makeImageBalance(canvas);
let presentation=normalizePresentation();
const grade={settings:()=>presentation.grade};
const currentViewMode=()=>sceneOutput?.monoSupported&&presentation.viewMode==='monochrome'?'monochrome':'rgb';
function applyPresentation(value){const next=normalizePresentation(value);const changed=next.viewMode!==presentation.viewMode;videoPreview.configure(next.video);presentation=next;if(changed)videoPreview.restart();}
async function syncPresentation(){applyPresentation(await api('/api/presentation',undefined,false));}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// Native browser viewport only; no fixed-resolution modes or device-pixel supersampling.
function displaySize(){return [Math.max(1,innerWidth),Math.max(1,innerHeight)];}
function resizeView(){const [w,h]=displaySize();renderer.setSize(w,h,false);canvas.style.width=w+'px';canvas.style.height=h+'px';canvas.style.position='absolute';canvas.style.left='0';canvas.style.top='0';canvas.style.transform='none';camera.aspect=w/h;camera.fov=2*Math.atan(1/camera.aspect)*180/Math.PI;camera.updateProjectionMatrix();}
let renderer,scene,camera,lighting,sceneOutput,seed,local,token,scenery,worldRevision,joined=false,paused=true,peers=new Map(),busy=false,netTimer=null,netEpoch=0;
let flight={speed:0,power:.65,pitch:0,bank:0,heading:0};
let worldClock=()=>Date.now(),clockMode='real';
async function syncClock(){const start=performance.now();const r=await api('/api/clock',undefined,false);clockMode=r.mode||'real';worldClock=clockMode==='frozen'?()=>r.epochMs:clockFromSample(r.epochMs,start,performance.now());}
let throttle=.65, needsRestart=false, resetting=false, endAt=null, endCapture=false, endNoticeAt=null, endMenu=false;
const desiredPos=new THREE.Vector3(),desiredRot=new THREE.Quaternion();
const pos=new THREE.Vector3(), rot=new THREE.Quaternion(), euler=new THREE.Euler(0,0,0,'YXZ');
const forward=new THREE.Vector3(), targetQ=new THREE.Quaternion();
function cameraPose(){camera.position.copy(pos);camera.quaternion.copy(rot);}
function initWorld(world){
 const s=world.seed;seed=s; renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});renderer.setPixelRatio(1);renderer.setSize(...displaySize(),false);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.94;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
 scene=new THREE.Scene();scene.background=new THREE.Color(HAZE_COLOR);scene.fog=new THREE.FogExp2(HAZE_COLOR,1/14000);camera=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,1,20000);resizeView();
 lighting=makeVisualLighting(scene,camera,renderer);sceneOutput=makeSceneOutput(renderer);
 let ground=null;if(world.generator==='legacy-island-v1'){ground=new THREE.PlaneGeometry(11000,11000,320,320);ground.rotateX(-Math.PI/2);const a=ground.attributes.position,colors=[];for(let i=0;i<a.count;i++){let x=a.getX(i),z=a.getZ(i),h=height(x,z,s);a.setY(i,h);colors.push(...shade(x,z,h,s));}ground.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));ground.computeVertexNormals();ground.userData.heightAt=(x,z)=>height(x,z,s);}else{scene.fog.density=rangeDensity(world.tileSize);}scenery=decorate(scene,renderer,ground,world,lighting.shared);
 pos.set(world.spawn.x,world.spawn.y,world.spawn.z);desiredPos.copy(pos);cameraPose();
 addEventListener('resize',()=>{resizeView();lighting.resize();});
}
function toy(color){const g=new THREE.Group();const mat=new THREE.MeshStandardMaterial({color,roughness:.5});const dark=new THREE.MeshStandardMaterial({color:0x294759});const part=(geo,m,x,y,z)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);g.add(o);return o;};part(new THREE.CapsuleGeometry(.65,5.7,4,12),mat,0,0,0).rotation.x=Math.PI/2;part(new THREE.BoxGeometry(11,.16,1.6),mat,0,.55,-.5);part(new THREE.BoxGeometry(3.2,.12,1.1),mat,0,.2,2.8);part(new THREE.BoxGeometry(.15,1.15,1.2),mat,0,.65,2.7);part(new THREE.SphereGeometry(.62,12,8),dark,0,.35,-.7);return g;}
function syncPeers(list){const visible=new Set();for(const p of list){if(p.id===local?.id)continue;visible.add(p.id);let entry=peers.get(p.id);if(!entry){const mesh=toy(p.color);mesh.position.set(p.x,p.y,p.z);mesh.quaternion.set(p.qx,p.qy,p.qz,p.qw);scene.add(mesh);entry={mesh,p:new THREE.Vector3(),q:new THREE.Quaternion()};peers.set(p.id,entry);}entry.p.set(p.x,p.y,p.z);entry.q.set(p.qx,p.qy,p.qz,p.qw);}for(const [id,e] of peers)if(!visible.has(id)){scene.remove(e.mesh);const mats=new Set();e.mesh.traverse(o=>{o.geometry?.dispose();if(o.material)mats.add(o.material)});for(const m of mats)m.dispose();peers.delete(id);}$('peers').textContent=`Other players: ${peers.size}`;}
async function api(path,body,auth=true){const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:{...(worldRevision?{'X-Sky-World':worldRevision}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...(auth&&token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(4000)});if(!response.ok){let err;try{err=await response.json();}catch{}const error=Error(err?.error||`${path}: HTTP ${response.status}`);error.reason=err?.reason;error.lastState=err?.lastState;error.status=response.status;throw error;}return response.json();}
function restore(p,instant=false){desiredPos.set(p.x,p.y,p.z);desiredRot.set(p.qx,p.qy,p.qz,p.qw).normalize();if(p.speed!==undefined){flight=p;throttle=p.power??throttle;}if(instant){pos.copy(desiredPos);rot.copy(desiredRot);cameraPose();}}
async function begin(reset=false){const r=await api('/api/civilian/begin',{reset});restore(r.state,true);compass.setWeather(r.weather);syncPeers(r.peers);needsRestart=false;clearEndScreen();}
async function join(){const b=$('join');b.disabled=true;try{let old;try{old=localStorage.getItem('sky.session')}catch{}const data=await api('/api/join',{token:old,name:$('name').value},false);token=data.token;local=data.player;try{localStorage.setItem('sky.session',token)}catch{}await begin();joined=true;paused=false;$('overlay').hidden=true;$('net').textContent='ONLINE';clearInterval(netTimer);netTimer=setInterval(network,50);}catch(e){$('message').textContent=e.message;}finally{b.disabled=false;}}
const prefKey='sky.controller.v2';
let prefs=normalizeSettings();try{prefs=normalizeSettings(JSON.parse(localStorage.getItem(prefKey)||'{}'));}catch{}
const dialog=$('controllerSettings');
let mousePoint=null;
function clearMouse(){mousePoint=null}
function currentMouse(){if(!mousePoint)return {roll:0,pitch:0};const r=canvas.getBoundingClientRect();return mouseAxes(mousePoint.x-r.left,mousePoint.y-r.top,r.width,r.height,prefs);}
canvas.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&joined&&!paused&&!document.hidden&&prefs.mode==='mouse')mousePoint={x:e.clientX,y:e.clientY};});
canvas.addEventListener('pointerleave',clearMouse);
canvas.addEventListener('pointercancel',clearMouse);
addEventListener('resize',clearMouse);
const allPads=()=>Array.from(navigator.getGamepads?.()||[]).filter(p=>p?.connected);
const selectedPad=()=>choosePad(allPads(),prefs);
function option(value,label){const o=document.createElement('option');o.value=String(value);o.textContent=label;return o;}
function fillOptions(select,count,prefix,current){select.replaceChildren(option(-1,'Disabled'));for(let i=0;i<count;i++)select.append(option(i,`${prefix} ${i}`));select.value=String(current);}
function fillSettings(){
 $('inputMode').value=prefs.mode;$('mouseSensitivity').value=String(prefs.mouseSensitivity);$('mouseSensitivityValue').textContent=prefs.mouseSensitivity.toFixed(2)+'×';$('mouseInvertPitch').checked=prefs.mouseInvertPitch;
 const dev=$('controllerDevice'),ids=[...new Set(allPads().map(p=>p.id))];dev.replaceChildren(option('','Auto select'));if(prefs.device&&!ids.includes(prefs.device))ids.push(prefs.device);for(const id of ids)dev.append(option(id,id));dev.value=prefs.device;
 const p=selectedPad();for(const k of ['roll','pitch','yaw']){fillOptions($(k+'Axis'),Math.max(8,p?.axes.length||0,prefs[k].axis+1),'Axis',prefs[k].axis);$(k+'Invert').checked=prefs[k].invert;$(k+'Sensitivity').value=String(prefs[k].sensitivity);}
 for(const k of ['throttleUp','throttleDown'])fillOptions($(k),Math.max(16,p?.buttons.length||0,prefs[k]+1),'Button',prefs[k]);$('controllerDeadzone').value=String(prefs.deadzone);$('deadzoneValue').textContent=prefs.deadzone.toFixed(2);
}
function applySettings(){const raw={mode:$('inputMode').value,mouseSensitivity:Number($('mouseSensitivity').value),mouseInvertPitch:$('mouseInvertPitch').checked,device:$('controllerDevice').value,deadzone:Number($('controllerDeadzone').value)};for(const k of ['roll','pitch','yaw'])raw[k]={axis:Number($(k+'Axis').value),invert:$(k+'Invert').checked,sensitivity:Number($(k+'Sensitivity').value)};for(const k of ['throttleUp','throttleDown'])raw[k]=Number($(k).value);prefs=normalizeSettings(raw);clearMouse();keys.clear();try{localStorage.setItem(prefKey,JSON.stringify(prefs));$('settingsStatus').textContent='Saved on this browser.';}catch{$('settingsStatus').textContent='Applied for this session; browser storage unavailable.';}showPad();}
function showPad(){const p=selectedPad(),label=prefs.mode==='mouse'?'Mouse + keyboard':prefs.mode==='keyboard'?'Keyboard only':p?`Gamepad: ${p.id}`:'Gamepad / keyboard fallback';$('pad').textContent=label;const v=n=>Number.isFinite(n)?n.toFixed(2):'--';const raw=p?Array.from(p.axes,(n,i)=>`A${i}: ${v(n)}`).join('  '):'No active controller';const active=p?Array.from(p.buttons,(b,i)=>b.value>.1?`B${i}: ${v(b.value)}`:'').filter(Boolean).join('  '):'';$('padDiagnostic').textContent=label+' | '+raw;$('rawAxes').textContent=raw;$('rawButtons').textContent=active||'No pressed buttons';const mouse=currentMouse();$('mappedAxes').textContent=prefs.mode==='mouse'?`MOUSE X ${v(mouse.roll)} | Y ${v(mouse.pitch)}`:['roll','pitch','yaw'].map(k=>`${k.toUpperCase()} ${v(readAxis(p,prefs[k],prefs.deadzone))}`).join('  |  ');}
$('openSettings').onclick=()=>{if(joined&&!paused)setPause(true);keys.clear();fillSettings();showPad();dialog.showModal();};
$('openSettingsMenu').onclick=$('openSettings').onclick;
$('settingsForm').addEventListener('change',()=>{applySettings();fillSettings();});
$('controllerDeadzone').addEventListener('input',()=>{$('deadzoneValue').textContent=Number($('controllerDeadzone').value).toFixed(2);});
$('mouseSensitivity').addEventListener('input',()=>{$('mouseSensitivityValue').textContent=Number($('mouseSensitivity').value).toFixed(2)+'×';});
$('resetSettings').onclick=()=>{prefs=normalizeSettings(DEFAULTS);fillSettings();applySettings();};
$('closeSettings').onclick=()=>{applySettings();dialog.close();};
dialog.addEventListener('close',()=>keys.clear());
for(const event of ['gamepadconnected','gamepaddisconnected'])addEventListener(event,()=>{showPad();if(dialog.open)fillSettings();});setInterval(showPad,100);
function controls(dt){
 const p=prefs.mode==='gamepad'?selectedPad():null;
 const keyboard={roll:axis('KeyD','KeyA'),pitch:axis('KeyW','KeyS'),yaw:axis('KeyE','KeyQ')};
 const pad=Object.fromEntries(['roll','pitch','yaw'].map(k=>[k,readAxis(p,prefs[k],prefs.deadzone)]));
 const command=mixGameInputs(prefs.mode,keyboard,pad,currentMouse());
 const increment=axis('ArrowUp','ArrowDown')+readButton(p,prefs.throttleUp)-readButton(p,prefs.throttleDown);
 throttle=clamp(throttle+increment*dt*.32,0,1);return {...command,throttle};
}
async function network(){if(!joined||busy)return;busy=true;try{if(resetting){resetting=false;try{await begin(true);setPause(false);}catch(e){clearEndScreen();needsRestart=false;throw e;}}else if(needsRestart){const r=await api('/api/state');compass.setWeather(r.weather);syncPeers(r.peers);}else{const c=paused||document.hidden?{aileron:0,elevator:0,rudder:0,throttle}:controls(.05);const r=await api('/api/civilian/step',{controls:c});const selected=throttle;restore(r.state);throttle=selected;compass.setWeather(r.weather);syncPeers(r.peers);}$('net').textContent=needsRestart?'FLIGHT ENDED':'ONLINE';}catch(e){if(!needsRestart||endAt===null){if(e.reason==='ground_contact'){showEndScreen(e.lastState);}else{$('net').textContent='FLIGHT STOPPED';needsRestart=true;setPause(true);$('message').textContent=e.message+' — press R or Restart flight.';$('join').textContent='Restart flight';}}}finally{busy=false;}}
// Game-over presentation only: keep the last displayed game frame, then show
// a generic red end-of-round notice. No change to the video codec or world clock.
const endFrame=$('endFrame'),endNotice=$('endNotice'),endContext=endFrame.getContext('2d');
function copyEndFrame(source){
 try{endFrame.width=source.width;endFrame.height=source.height;endContext.drawImage(source,0,0);endFrame.hidden=false;endCapture=false;return true}catch{return false}
}
function showEndScreen(lastState){
 needsRestart=true;paused=true;keys.clear();clearMouse();hudLayout.cancel();
 for(const d of [dialog,hudTextDialog])if(d.open)d.close();
 $('overlay').hidden=true;endNotice.hidden=true;$('endRestart').hidden=true;
 endAt=performance.now();endNoticeAt=null;endMenu=false;endCapture=true;
 const display=$('videoView');if(!display.hidden)copyEndFrame(display);
 // Only use the last valid state already computed by the game server.
 if(lastState&&['x','y','z','qx','qy','qz','qw'].every(k=>Number.isFinite(lastState[k])))restore(lastState,true);
 compass.update(rot,0,true);rollHud.update(rot,true);hudVisible=true;
 $('telemetry').textContent=`${Math.round(flight.speed*3.6)} km/h  |  ${Math.round(pos.y)} m  |  ${videoPreview.label()}`;
 $('net').textContent='FLIGHT ENDED';
}
function openEndMenu(){
 if(endAt===null||endMenu)return;
 endMenu=true;endNotice.hidden=true;$('endRestart').hidden=true;
 setPause(true);$('join').textContent='Restart flight';
 $('message').textContent='Flight ended. Press R or select Restart flight.';
}
function updateEndScreen(now){
 if(endAt===null||endMenu||document.hidden)return;
 if(endNoticeAt===null){
  if(now-endAt<endScreenTiming.message)return;
  endNoticeAt=now;endNotice.hidden=false;$('endRestart').hidden=false;
 }
 const left=endCountdown(now-endNoticeAt);
 $('endCountdown').textContent=left+' s';
 if(left===0)openEndMenu();
}
function clearEndScreen(){
 if(endAt!==null)videoPreview.restart();
 endAt=null;endCapture=false;endNoticeAt=null;endMenu=false;endFrame.hidden=true;endNotice.hidden=true;$('endRestart').hidden=true;
}
$('endRestart').onclick=()=>{if(endNoticeAt!==null&&!endMenu)resetting=true};
function setPause(v){paused=v;keys.clear();clearMouse();$('overlay').hidden=!v;if(v){$('join').textContent='Resume';$('message').textContent='Menu open. The shared world continues running.';} }
$('join').onclick=()=>joined?(needsRestart?resetting=true:setPause(false)):join();
addEventListener('keydown',e=>{if(hudLayout.active){if(e.code==='Escape'){e.preventDefault();hudLayout.cancel()}return}if(!joined||dialog.open||hudTextDialog.open||['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;if(['ArrowUp','ArrowDown','Space'].includes(e.code))e.preventDefault();if(e.code==='KeyR'){if(endAt===null||endNoticeAt!==null)resetting=true;return;}if(e.code==='Escape'){if(endNoticeAt!==null)openEndMenu();else if(!needsRestart)setPause(!paused);return;}if(!paused)keys.add(e.code);});addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>{keys.clear();clearMouse()});document.addEventListener('visibilitychange',()=>{keys.clear();clearMouse();if(document.hidden){videoPreview.suspend();if(joined&&!paused&&endAt===null)setPause(true);if(joined)network();}else{videoPreview.resume();syncPresentation().catch(()=>{});if(joined)network();}});
addEventListener('pagehide',()=>{videoPreview.dispose();if(joined&&token)fetch('/api/leave',{method:'POST',headers:{Authorization:`Bearer ${token}`,'X-Sky-World':worldRevision},keepalive:true}).catch(()=>{});});
function axis(pos,neg){return Number(keys.has(pos))-Number(keys.has(neg));}function dead(x){return !Number.isFinite(x)||Math.abs(x)<.13?0:clamp(x,-1,1);}
function step(dt){if(!joined)return;const t=1-Math.exp(-dt*22);pos.lerp(desiredPos,t);rot.slerp(desiredRot,t);cameraPose();}
let last=performance.now(),lastDraw=0,frames=0,lastFps=last,fps=0;
function loop(now){requestAnimationFrame(loop);let dt=Math.min(.08,(now-last)/1000);last=now;step(dt);const showHud=hudLayout.active||endAt!==null||(joined&&!paused);if(showHud!==hudVisible||(showHud&&endAt===null&&now-lastHud>=HUD_INTERVAL_MS)){const hudDt=Math.min(.25,Math.max(0,(now-lastHud)/1000));lastHud=now;hudVisible=showHud;compass.update(rot,hudDt,showHud);rollHud.update(rot,showHud);}for(const e of peers.values()){let t=1-Math.exp(-dt*8);e.mesh.position.lerp(e.p,t);e.mesh.quaternion.slerp(e.q,t);}updateEndScreen(now);if((endAt===null||endCapture)&&now-lastDraw>=1000/renderLimit){lastDraw=now-(now-lastDraw)%(1000/renderLimit);const epoch=worldClock(now),light=lighting.update(epoch,now/1000);scenery.update(camera,now/1000,epoch);lighting.setViewMode(currentViewMode());sceneOutput.setViewMode(currentViewMode());lighting.register();$('worldClock').textContent=worldTimeLabel(light.hour)+' WORLD TIME · UTC+2'+(clockMode==='frozen'?' · FROZEN':'');if(new URLSearchParams(location.search).get('lighting')==='1')$('worldClock').textContent+=' · '+sceneOutput.mode+' · SUN '+light.elevation.toFixed(1)+'° · CSM '+lighting.shadowMaps()+'/3';sceneOutput.setGrade(balance.settings(grade.settings()),now);sceneOutput.render(scene,camera);if(endCapture)copyEndFrame(canvas);if(endAt===null)videoPreview.capture(now);if(sceneOutput.gradeSupported)balance.sample(grade.settings(),now);frames++;}if(endAt===null)videoPreview.present(now);if(now-lastFps>1000){fps=frames*1000/(now-lastFps);frames=0;lastFps=now;$('renderstats').textContent=`${renderer.domElement.width} × ${renderer.domElement.height} | ${(sceneOutput.stats??renderer.info.render).triangles.toLocaleString()} tris | ${(sceneOutput.stats??renderer.info.render).calls} draws | ${scenery.stats().near} detailed trees${scenery.stats().tiles!==undefined?' | '+scenery.stats().tiles+' tiles · '+scenery.stats().pending+' queued · '+scenery.stats().failures+' errors · '+(scenery.stats().hamlets??0)+' hamlets':''}`;const vs=videoPreview.stats();$('videoDiagnostics').textContent=vs.mode==='avc'||vs.mode==='approx'?`${vs.fps.toFixed(1)} video FPS | ${vs.age.toFixed(0)} ms frame age | ${vs.mode==='avc'?vs.decodeAge.toFixed(0)+' ms capture-to-decoded | ':''}${vs.discarded+(vs.workerDrops??0)} observed drops / interval | ${(vs.intervalMs??0).toFixed(1)} ms frame interval${vs.mode==='avc'?' | enc '+(vs.encodeMs??0).toFixed(1)+' ms / dec '+(vs.decodeMs??0).toFixed(1)+' ms':''}`:'Video: '+vs.mode;$('gradeStatus').textContent=sceneOutput.gradeSupported?'View: '+(currentViewMode()==='monochrome'?'MONO ART':'RGB')+' · Color grade: '+(grade.settings().enabled?'ON':'OFF'):'Direct RGB · monochrome artwork unavailable';if(endAt===null)$('telemetry').textContent=`${Math.round(flight.speed*3.6)} km/h  |  ${Math.round(pos.y)} m  |  ${videoPreview.label()}`;}}
try{const health=await api('/api/health',undefined,false);worldRevision=health.world.revision;compass.setWeather(health.weather);await syncPresentation();if(document.hidden)videoPreview.suspend();setInterval(()=>syncPresentation().catch(()=>{}),5000);await syncClock();setInterval(()=>syncClock().catch(()=>{}),5000);initWorld(health.world);$('worldName').textContent=health.world.name;await scenery.ready;$('message').textContent='Ready. Enter the world to begin.';$('join').disabled=false;requestAnimationFrame(loop);}catch(e){$('join').disabled=true;$('message').textContent=`Startup failed: ${e.message}`;console.error(e);}
