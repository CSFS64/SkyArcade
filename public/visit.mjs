import * as THREE from '/vendor/three.module.js';
import {decorate} from './scenery.mjs';
import {makeVisualLighting,makeSceneOutput} from './visual-lighting.mjs';
import {makeWalkOutput} from './walk-output.mjs';
import {makeWalkSky} from './walk-sky.mjs';
import {makeWalkGrass} from './walk-grass.mjs';
import {updateWind} from './wind.mjs';
import {makeCrashFx} from './crash-fx.mjs';
import {makeDestruction} from './destruction.mjs';
import {BUILDINGS,setBuildingHidden} from './countryside-props.mjs';
import {nearGroundHeight} from './countryside-layout.mjs';
import {SCENE_PROFILE} from './village-visual.mjs';
// First-person scenery profile: weathered facades, rooms behind windows, real buildings in the first LOD ring.
SCENE_PROFILE.walk=true;
import {HAZE_COLOR,rangeDensity} from './atmosphere.mjs';
import {clockFromSample,worldTimeLabel} from './world-light.mjs';
import {makeAircraftAvatar,makeWalkerAvatar,remoteSet} from './avatars.mjs';
import {marketArrival,settlementArrival,chooseSettlement,walkGround,blocksResident,stepResident,moveIntent,EYE_HEIGHT,BODY_RADIUS,settlementLabels} from './visit-motion.mjs';
const $=id=>document.getElementById(id),canvas=$('visitView'),keys=new Set();
let renderer,scene,camera,lighting,output,scenery,world,site,player,clock=()=>Date.now(),revision;
let walkGrass=null,walkSky=null,aircraft=null,walkers=null,mySpeed=0,lastPos=null;
let crashFx=null,crashSeq=-1,damageSeq=-1,damageEpoch=-1,destruction=null,boomBusy=false; // shared crash explosions; B sets one off where you look
function acceptCrashes(p){if(!crashFx||!p)return;if(p.weather)crashFx.setWind(p.weather);if(Array.isArray(p.crashes))crashFx.sync(p.crashes);if(Number.isSafeInteger(p.crashSeq))crashSeq=p.crashSeq;if(destruction&&Number.isSafeInteger(p.damageEpoch)&&p.damageEpoch!==damageEpoch){if(damageEpoch>=0)destruction.reset();damageEpoch=p.damageEpoch;}if(destruction){destruction.crashes(p.crashes);destruction.snapshot(p.damage);}if(Number.isSafeInteger(p.damageSeq))damageSeq=p.damageSeq;}
// Native resolution; dynamic resolution (60–100%) keeps the frame rate, TAA hides the scaling.
let renderScale=1,frameAvg=1/60,lastScaleCheck=0;
const detail=$('detail');
try{const saved=localStorage.getItem('skyarcade.walkDetail');if(['auto','low','medium','high'].includes(saved))detail.value=saved;}catch{}
function tuneDetail(){
 const auto=renderScale<.71?.63:renderScale<.87?.82:1;
 SCENE_PROFILE.range.value=({low:.63,medium:.82,high:1})[detail.value]??auto;
}
detail.onchange=()=>{tuneDetail();try{localStorage.setItem('skyarcade.walkDetail',detail.value);}catch{}};
tuneDetail();
let ready=false,loading=true,jump=false,yaw=0,pitch=0,last=0,lastDraw=0,lastHud=0,frames=0,frameMs=0,trafficBusy=false;
const visitorId=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const locked=()=>document.pointerLockElement===canvas;
function setPanel(title,message,busy){
 loading=busy;$('heading').textContent=title;$('status').textContent=message;$('panel').hidden=false;
 $('resume').disabled=busy||!ready;$('next').disabled=busy||!ready;
}
async function api(path,body){
 const r=await fetch(path,{method:body?'POST':'GET',headers:{...(revision?{'X-Sky-World':revision}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error(path+' HTTP '+r.status);return r.json();
}
async function syncClock(){const start=performance.now(),c=await api('/api/clock');clock=c.mode==='frozen'?()=>c.epochMs:clockFromSample(c.epochMs,start,performance.now(),Number.isFinite(c.rate)?c.rate:1);}
function resize(){
 if(!renderer||!camera)return;
 const w=Math.max(1,canvas.clientWidth||innerWidth),h=Math.max(1,canvas.clientHeight||innerHeight),scale=renderScale;
 const ratio=Math.min(2,Math.max(1,devicePixelRatio||1));
 if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio);
 renderer.setSize(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)),false);
 const aspect=w/h;if(Math.abs(camera.aspect-aspect)>1e-6){camera.aspect=aspect;camera.updateProjectionMatrix();lighting.resize();}
 output?.resetHistory?.();lighting.invalidateShadows();
}
let eyeY;
function pose(dt=0){
 // Smooth only the eye over individual treads. The feet stay on the physical step.
 eyeY=dt&&player.grounded&&Math.abs(eyeY-player.y)<.45?player.y+(eyeY-player.y)*Math.exp(-dt*16):player.y;
 camera.position.set(player.x,eyeY+EYE_HEIGHT,player.z);camera.rotation.set(pitch,yaw,0,'YXZ');
 // A nearby blast shakes the ground under the walker (arrives with its sound).
 const k=crashFx?.shake??0;if(k>.002){const t=performance.now()/1000;camera.position.y+=Math.sin(t*61)*.05*k;camera.rotation.x+=Math.sin(t*47+1)*.012*k;camera.rotation.z+=Math.sin(t*53+2)*.01*k;}}
function place(s){site=s;player={x:s.x,y:s.y,z:s.z,vy:0,grounded:true};yaw=s.yaw;pitch=s.pitch??0;pose();output?.resetHistory?.();lighting.invalidateShadows();$('place').textContent=(settlementLabels[s.type]||s.type)+' · '+s.homes+' 栋建筑 · '+s.key;}
const ground=(x,z)=>walkGround(world,x,z),blocked=(x,z)=>blocksResident(world,x,z)||scenery.blocksWalk(x,z,BODY_RADIUS);
function clearArrival(){
 // Spawn selection runs before the worker has placed posts and fences.
 if(!blocked(player.x,player.z))return;
 for(let i=1;i<=12;i++)for(let j=0;j<12;j++){
  const x=site.x+i*.36*Math.cos(j*Math.PI/6),z=site.z+i*.36*Math.sin(j*Math.PI/6);
  if(!blocked(x,z)&&ground(x,z)>.15){place({...site,x,z,y:ground(x,z)});return;}
 }
}
// B: set off a crash explosion where you are looking (the server sweeps the look ray through the scenery).
async function boom(){if(boomBusy||!player)return;boomBusy=true;
 try{const d=new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion);
  const r=await api('/api/visit/boom',{id:visitorId,x:camera.position.x,y:camera.position.y,z:camera.position.z,dx:d.x,dy:d.y,dz:d.z});
  if(r.hit)void traffic();
 }catch(e){console.warn('Boom:',e.message);}finally{boomBusy=false;}}
async function traffic(){if(!ready||!player||trafficBusy||document.hidden)return;trafficBusy=true;
 try{const p=await api('/api/visit/ambient',{id:visitorId,x:player.x,y:player.y,z:player.z,yaw,speed:mySpeed,seq:scenery.ambientSeq,crashSeq,damageSeq});scenery.acceptAmbient(p.ambient);acceptCrashes(p);aircraft?.sync(p.peers);walkers?.sync(p.walkers);}catch(e){console.warn('Visit traffic:',e.message);}finally{trafficBusy=false;}
}
function lock(){if(!ready||loading)return;try{const p=canvas.requestPointerLock();p?.catch?.(()=>setPanel('居民参观','鼠标锁定失败，请点击重试。',false));}catch{setPanel('居民参观','浏览器不支持鼠标锁定。',false);}}
$('resume').onclick=lock;canvas.onclick=lock;
document.addEventListener('pointerlockchange',()=>{keys.clear();jump=false;if(locked()&&!loading)$('panel').hidden=true;else if(!loading&&ready)setPanel('参观暂停','点击继续，或前往其他随机定居点。',false);});
document.addEventListener('mousemove',e=>{if(!locked()||loading)return;yaw-=e.movementX*.002;pitch=Math.max(-1.52,Math.min(1.52,pitch-e.movementY*.002));});
document.addEventListener('keydown',e=>{
 if(e.code==='KeyR'&&!e.repeat&&ready&&!loading){e.preventDefault();void next();return;}
 if(e.code==='KeyB'&&!e.repeat&&ready&&!loading&&locked()){e.preventDefault();void boom();return;}
 if(!locked()||loading)return;if(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','Space'].includes(e.code)){e.preventDefault();keys.add(e.code);if(e.code==='Space'&&!e.repeat)jump=true;}
});
document.addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>{keys.clear();jump=false;});
document.addEventListener('visibilitychange',()=>{keys.clear();jump=false;lastDraw=0;frameAvg=1/60;output?.resetHistory?.();});
async function next(){
 if(!ready||loading)return;
 const target=chooseSettlement(world,site.key);
 if(!target){setPanel('居民参观','没有找到另一个可用定居点。',false);return;}
 setPanel('正在前往新的定居点','正在加载周围道路、建筑和植被…',true);if(locked())document.exitPointerLock();keys.clear();jump=false;
 const old=site;place(target);void traffic();
 // The render loop continues pumping the existing streamer; never rebuild the source tree assets.
 const deadline=performance.now()+60000;
 while(!scenery.isTileReady(target.x,target.z)&&performance.now()<deadline){await new Promise(r=>setTimeout(r,100));}
 if(!scenery.isTileReady(target.x,target.z)){place(old);setPanel('定居点加载失败','已返回上一个地点。请重试。',false);return;}
 clearArrival();setPanel('抵达新定居点','点击继续参观。',false);
}
$('next').onclick=()=>void next();
function loop(now){
 requestAnimationFrame(loop);if(!ready)return;
 const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;
 if(locked()&&!loading&&!document.hidden){const f=Number(keys.has('KeyW'))-Number(keys.has('KeyS')),s=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));player=stepResident(player,moveIntent(yaw,f,s,keys.has('ShiftLeft')||keys.has('ShiftRight')),dt,ground,blocked,jump);jump=false;}

 if(lastPos&&dt>0){const v=Math.hypot(player.x-lastPos.x,player.z-lastPos.z)/dt;mySpeed+=(v-mySpeed)*Math.min(1,dt*6);}lastPos={x:player.x,z:player.z};
 aircraft?.update(dt);walkers?.update(dt);
 pose(dt);if(document.hidden||(lastDraw&&now-lastDraw<1000/60-.75))return;
 if(lastDraw)frameAvg+=(Math.min(.25,(now-lastDraw)/1000)-frameAvg)*.05;
 lastDraw=now;
 if(now-lastScaleCheck>2000){lastScaleCheck=now;const next=frameAvg>1/45?Math.max(.6,renderScale-.1):frameAvg<1/57?Math.min(1,renderScale+.05):renderScale;if(Math.abs(next-renderScale)>.001){renderScale=next;tuneDetail();resize();}}
 const start=performance.now(),epoch=clock(now),light=lighting.update(epoch,now/1000);walkSky?.update(lighting.shared,now/1000);output.setSun?.(lighting.shared.direction.value,lighting.shared.direct.value);updateWind(now/1000);walkGrass?.update(camera);scenery.update(camera,now/1000,epoch);crashFx?.update(camera,now);destruction?.update(now,camera);lighting.register();output.render(scene,camera,now);frameMs=performance.now()-start;scenery.setFrameCost(frameMs);frames++;
 if(now-lastHud>=1000){$('worldTime').textContent=worldTimeLabel(light.hour)+' 世界时间 · UTC+2';$('perf').textContent=Math.round(frames*1000/(now-lastHud))+' FPS · '+Math.round(frameMs)+' ms · '+Math.round(renderScale*100)+'% · '+(scenery.stats().pending??0)+' 场景任务';lastHud=now;frames=0;}
}
try{
 const health=await api('/api/health');world=health.world;revision=world.revision;
 const visit=new URLSearchParams(location.search).get('visit');
 const coords=/^(-?\d+),(-?\d+)$/.exec(visit);
 const market=visit==='market'?marketArrival(world):null;
 const target=coords&&settlementArrival(world,Number(coords[1]),Number(coords[2]));
 site=target??market??chooseSettlement(world);if(!site)throw Error('当前地图没有可参观的程序化定居点。');
 await syncClock();renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
 scene=new THREE.Scene();scene.background=new THREE.Color(HAZE_COLOR);scene.fog=new THREE.FogExp2(HAZE_COLOR,rangeDensity(world.tileSize)*.60);/* walking scale: lighter aerial haze */camera=new THREE.PerspectiveCamera(65,innerWidth/innerHeight,.15,20000);lighting=makeVisualLighting(scene,camera,renderer,{walk:true});resize();try{output=makeWalkOutput(renderer);}catch(e){console.warn('First-person output unavailable, using the standard pass:',e.message);output=makeSceneOutput(renderer);}
 lighting.setCoverageSamples(output.samples??0);
 aircraft=remoteSet(scene,makeAircraftAvatar);walkers=remoteSet(scene,makeWalkerAvatar);
 place(site);scenery=decorate(scene,renderer,null,world,lighting.shared,undefined,site);await scenery.ready;try{crashFx=makeCrashFx(scene,{renderer,light:lighting.shared,groundAt:(x,z)=>nearGroundHeight(world,x,z),walk:true});}catch(e){console.warn('Crash effects unavailable:',e.message);}try{destruction=makeDestruction(scene,{buildings:BUILDINGS,setHidden:setBuildingHidden,groundAt:(x,z)=>nearGroundHeight(world,x,z),register:()=>lighting.register(),crashFx});}catch(e){console.warn('Building destruction unavailable:',e.message);}clearArrival();try{walkSky=await makeWalkSky(scene);}catch(e){console.warn('Photographed sky unavailable, keeping the procedural sky:',e.message);}
  try{walkGrass=makeWalkGrass(scene,world);}catch(e){console.warn('Grass field unavailable:',e.message);}lighting.register();
 ready=true;last=lastHud=performance.now();requestAnimationFrame(loop);setInterval(()=>syncClock().catch(console.warn),5000);setInterval(traffic,250);void traffic();addEventListener('resize',resize);document.addEventListener('fullscreenchange',()=>{resize();requestAnimationFrame(resize);});
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();ready=false;if(locked())document.exitPointerLock();setPanel('图形上下文丢失','请刷新页面重新进入。',true);});
 setPanel('居民参观',target?'已抵达定居点 '+target.key+'。点击进入第一人称。':coords?'指定位置没有可参观的定居点，已前往 '+site.key+'。':market?'已到达小镇商店。点击进入第一人称。':'已到达随机定居点。点击进入第一人称。',false);
}catch(e){console.error(e);setPanel('加载失败',String(e.message||e)+' 请检查场景素材后刷新。',true);}
