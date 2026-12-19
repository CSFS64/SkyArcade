import {createWorldViewClock,worldClockLabel} from './world-light.mjs';
import {mapBounds,validDraft,budgetedResolution} from './ground-map.mjs';
import {contains} from './world-pack.mjs';
import {headingVector,rayToEdge,cameraEdges,mapName,distanceLabel,coordinateLabel,nextFlightFocus} from './ground-overlay.mjs';
const $=id=>document.getElementById(id),cv=$('map'),ctx=cv.getContext('2d');
const lobbyMap=location.pathname==='/team-map/',origin=location.origin;
const explicitPair=new URLSearchParams(location.search).get('session')==='pair';
const relay=(type,extra={})=>{if(lobbyMap&&parent!==window)parent.postMessage({type:'sky-team-map:'+type,...extra},origin);};
let lobbySpots=[],lobbyActive=false,pickEnabled=false,keyboardMarker=null,watchTargets=[],watchSignature='',watchBusy=false,watchMessage='',watchMessageTimer;
let pairGeneration=0,pairing=false;
const mapActive=()=>!document.hidden&&(!lobbyMap||lobbyActive);
const groundClock=createWorldViewClock();let clockRead=false;
function renderWorldClock(){
 const el=$('groundClock'),next=worldClockLabel(groundClock.read(performance.now())?.epochMs);
 if(el.textContent!==next)el.textContent=next;
}
async function sampleWorldClock(){
 if(!mapActive()||clockRead)return;
 clockRead=true;const start=performance.now();
 try{groundClock.update(await req('/api/clock',{cache:'no-store'}),start,performance.now());}
 catch{}finally{clockRead=false;renderWorldClock();}
}
if(lobbyMap){
 document.body.classList.add('lobby-map');
 cv.tabIndex=0;cv.setAttribute('aria-label','队伍起飞地图：拖动平移，滚轮缩放；方向键移动选点光标，回车保存位置');
 addEventListener('message',e=>{
  if(e.origin!==origin||e.source!==parent||e.data?.type!=='sky-team-map:state')return;
  const next=e.data.active!==false,changed=lobbyActive!==next;
  lobbyActive=next;
  lobbySpots=next&&Array.isArray(e.data.markers)?e.data.markers.slice(0,4):[];
  pickEnabled=next&&e.data.enabled===true;
  listWatchables(next&&e.data.canWatch===true?lobbySpots.filter(m=>m.live&&!m.self):[]);
  if(!next){keyboardMarker=null;drag=null;cv.classList.remove('dragging');}
  cv.classList.toggle('picking',pickEnabled);
  if(changed)updateActivity();else redraw();
 });
}
let world,bounds,raster=null,center={x:0,z:0},zoom=1,baseScale=1,points=[],drawing=false,telemetry=null,token=null,busy=false,drag=null,frame=0,worker,workerReady=false,request=null,following=true,focusedFlight=null;
let mapMessage='加载地图…',linkMessage='',tiles=new Map(),images=new Map(),failed=new Set(),bytes=0,touch=0;
const CACHE_LIMIT=(lobbyMap?24:96)*1024*1024;
let trail=null,sites=[],round=null,missionBusy=false,missionSignature='';
const W=()=>cv.clientWidth,H=()=>cv.clientHeight,scale=()=>baseScale*zoom,dpr=()=>Math.min(2,devicePixelRatio||1);
const screen=(x,z)=>({x:(x-center.x)*scale()+W()/2,y:(z-center.z)*scale()+H()/2});
const local=(x,y)=>({x:center.x+(x-W()/2)/scale(),z:center.z+(y-H()/2)/scale()});
const key=(x,z)=>x+','+z;
function status(){$('status').textContent=mapMessage||watchMessage||linkMessage;}
function mapLoadFailed(){document.documentElement.dataset.groundLoadFailed='true';relay('load-error');}
function listWatchables(items){
 watchTargets=items.filter(m=>typeof m.id==='string'&&[m.x,m.z].every(Number.isFinite));
 const select=$('mapWatchPilot'),last=select.value;
 const signature=JSON.stringify(watchTargets.map(m=>[m.id,mapName(m.name)]));
 if(signature!==watchSignature){
  watchSignature=signature;
  select.replaceChildren(new Option('选择飞行员',''),...watchTargets.map(m=>new Option(mapName(m.name),m.id)));
  if(watchTargets.some(m=>m.id===last))select.value=last;
 }
 $('mapWatch').hidden=!watchTargets.length;
 $('mapWatchGo').disabled=watchBusy||!select.value;
}
function pickWatchMarker(x,y){
 let picked=null,dist=22;
 for(const m of watchTargets){
  const q=screen(m.x,m.z),d=Math.hypot(q.x-x,q.y-y);
  if(d<=dist){dist=d;picked=m.id;}
 }
 if(!picked)return false;
 $('mapWatchPilot').value=picked;
 $('mapWatchGo').disabled=watchBusy;
 $('mapWatchGo').focus();redraw();return true;
}
function noticeWatch(message){
 clearTimeout(watchMessageTimer);watchMessage=message;status();
 watchMessageTimer=setTimeout(()=>{watchMessage='';status();},3800);
}
$('mapWatchPilot').onchange=()=>{$('mapWatchGo').disabled=watchBusy||!$('mapWatchPilot').value;redraw();};
$('mapWatchGo').onclick=async()=>{
 const pilot=$('mapWatchPilot').value;
 if(watchBusy||!watchTargets.some(m=>m.id===pilot))return;
 if(lobbyMap){relay('watch',{pilot});return;}
 watchBusy=true;$('mapWatchGo').disabled=true;
 try{
  await req('/api/watch',{method:'POST',credentials:explicitPair?'omit':'same-origin',
   headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({pilot})});
  noticeWatch('已发出观战请求，切回游戏查看。');
 }catch(e){noticeWatch(e.status===409?'该队友不再可观战。':'未能发起观战，请重试。');}
 finally{watchBusy=false;$('mapWatchGo').disabled=!$('mapWatchPilot').value;}
}
function setFollow(on){following=on;$('follow').setAttribute('aria-pressed',String(on));}
function fit(){if(!bounds)return;setFollow(false);center={x:(bounds.minX+bounds.maxX)/2,z:(bounds.minZ+bounds.maxZ)/2};zoom=1;redraw();}
function resize(){const d=dpr(),w=Math.max(1,W()),h=Math.max(1,H());cv.width=Math.round(w*d);cv.height=Math.round(h*d);ctx.setTransform(cv.width/w,0,0,cv.height/h,0,0);if(bounds)baseScale=Math.min(w/(bounds.maxX-bounds.minX),h/(bounds.maxZ-bounds.minZ))*.98;redraw();}
function redraw(){if(mapActive()&&!frame)frame=requestAnimationFrame(()=>{frame=0;if(mapActive()){draw();schedule();}});}
function updateActivity(){
 const active=mapActive();
 worker?.postMessage({kind:'activity',active});
 if(!active){if(frame)cancelAnimationFrame(frame);frame=0;return;}
 resize();renderWorldClock();void sampleWorldClock();
 if(!lobbyMap&&world){void poll();void pollMissions();}
}
function path(pts){ctx.beginPath();pts.forEach((p,i)=>{const q=screen(p.x,p.z);if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);});}
function visible(){
 if(!world||world.generator!=='fictional-rolling-v1')return [];
 const s=world.tileSize,b=world.bounds,lo=local(0,0),hi=local(W(),H()),out=[];
 for(let z=Math.max(b.minZ,Math.floor(lo.z/s));z<=Math.min(b.maxZ,Math.floor(hi.z/s));z++)for(let x=Math.max(b.minX,Math.floor(lo.x/s));x<=Math.min(b.maxX,Math.floor(hi.x/s));x++)out.push({x,z,d:Math.hypot((x+.5)*s-center.x,(z+.5)*s-center.z)});
 return out.sort((a,b)=>a.d-b.d);
}
function schedule(){
 if(!mapActive()||!workerReady||request||!bounds)return;
 const s=world.tileSize,list=visible(),cap=lobbyMap?1024:2048;
 const size=Math.min(cap,budgetedResolution(scale()*s*dpr(),list.length,CACHE_LIMIT));
 if(!size)return;
 // Fill the center with previews, refine it first, then fill and refine the outer ring.
 const near=list.slice(0,4),outer=list.slice(4);
 for(const [group,want] of [[near,256],[near,size],[outer,256],[outer,size]])for(const t of group){
  const k=key(t.x,t.z),have=images.get(k);
  if((have?.size??0)>=want||failed.has(k+':'+want))continue;
  request={tx:t.x,tz:t.z,size:want};worker.postMessage({kind:'detail',...request});return;
 }
}
function imageFrom(data,w,h){const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').putImageData(new ImageData(data,w,h),0,0);return c;}
function cacheTile(m){
 const k=key(m.tx,m.tz),old=images.get(k);
 if(old&&old.size>=m.size)return;
 if(old){bytes-=old.size**2*4;old.canvas.width=old.canvas.height=1;}
 images.set(k,{size:m.size,canvas:imageFrom(m.data,m.size,m.size),at:++touch});bytes+=m.size**2*4;
 const inView=new Set(visible().map(t=>key(t.x,t.z)));
 for(const [k,v] of [...images].sort((a,b)=>Number(inView.has(a[0]))-Number(inView.has(b[0]))||a[1].at-b[1].at)){
  if(bytes<=CACHE_LIMIT)break;images.delete(k);bytes-=v.size**2*4;v.canvas.width=v.canvas.height=1;
 }
}
function roof(h){
 const p=screen(h.x,h.z),s=scale(),w=h.w*s,d=h.d*s;if(Math.max(w,d)<.7)return;
 const shade=h.height*s*.28,flat=h.kind==='apartment'||h.kind==='industry'||h.kind==='tower';
 const col=h.roofColor!==null?'#'+h.roofColor.toString(16).padStart(6,'0'):['#858379','#8b6555','#626f71','#9a8b77'][Math.min(3,Math.floor((h.roof??.2)*4))];
 ctx.save();ctx.translate(p.x+shade,p.y+shade);ctx.rotate(-h.angle);ctx.fillStyle='#18251e77';ctx.fillRect(-w/2,-d/2,w,d);ctx.restore();
 ctx.save();ctx.translate(p.x,p.y);ctx.rotate(-h.angle);ctx.fillStyle=col;ctx.fillRect(-w/2,-d/2,w,d);
 if(!flat&&d>2&&w>2){ctx.fillStyle='#171a182e';ctx.fillRect(-w/2,0,w,d/2);ctx.fillStyle='#fff3d01e';ctx.fillRect(-w/2,-d/2,w,d/2);ctx.strokeStyle='#d2c2a477';ctx.lineWidth=Math.min(.7,d*.12);ctx.beginPath();ctx.moveTo(-w/2,0);ctx.lineTo(w/2,0);ctx.stroke();}
 ctx.restore();
}
function drawRoute(){
 if(!points.length)return;ctx.lineJoin='round';ctx.lineCap='round';
 if(points.length>1){path(points);ctx.strokeStyle='#18211bcc';ctx.lineWidth=4.5;ctx.stroke();ctx.strokeStyle='#ffca55';ctx.lineWidth=2;ctx.stroke();
  for(let i=1;i<points.length;i++){const a=screen(points[i-1].x,points[i-1].z),b=screen(points[i].x,points[i].z),dx=b.x-a.x,dy=b.y-a.y;if(Math.hypot(dx,dy)<42)continue;
   ctx.save();ctx.translate((a.x+b.x)/2,(a.y+b.y)/2);ctx.rotate(Math.atan2(dy,dx));ctx.beginPath();ctx.moveTo(6,0);ctx.lineTo(-4,-4);ctx.lineTo(-4,4);ctx.closePath();ctx.fillStyle='#ffca55';ctx.strokeStyle='#382c13';ctx.lineWidth=1.2;ctx.stroke();ctx.fill();ctx.restore();
  }
 }
 for(const [i,p] of points.entries()){const q=screen(p.x,p.z);ctx.beginPath();ctx.arc(q.x,q.y,7,0,Math.PI*2);ctx.fillStyle='#ffca55';ctx.strokeStyle='#28291c';ctx.lineWidth=1.5;ctx.stroke();ctx.fill();ctx.fillStyle='#19221e';ctx.font='bold 10px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),q.x,q.y+.5);}
 ctx.textAlign='start';ctx.textBaseline='alphabetic';
}
// Keep labels upright, compact and legible over the aerial imagery.
function mapLabel(text,x,y,color='#e9f7f9'){
 ctx.save();ctx.font='600 10px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
 const w=ctx.measureText(text).width+8;ctx.fillStyle='#101b20de';ctx.fillRect(x-w/2,y-7,w,14);
 ctx.fillStyle=color;ctx.fillText(text,x,y+.2);ctx.restore();
}
function segment(a,b,color,width=1,dash=[]){
 ctx.save();ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='butt';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.restore();
}
function drawOwnGuides(){
 const p=telemetry?.state;if(!p)return;
 const q=screen(p.x,p.z);
 if(trail?.points.length){
  const pts=trail.points;path(pts);ctx.lineTo(q.x,q.y);
  ctx.strokeStyle='#142c2dc9';ctx.lineWidth=3;ctx.stroke();ctx.strokeStyle='#4cbca9';ctx.lineWidth=1.5;ctx.stroke();
 }
 if(telemetry.station){
  const a=screen(telemetry.station.x,telemetry.station.z);
  segment(a,q,'#142228cc',3,[6,5]);segment(a,q,'#f1f6ef',1.15,[6,5]);
  // Place the distance label on the visible portion of the station line.
  const dx=q.x-a.x,dy=q.y-a.y,l=Math.hypot(dx,dy);
  if(l>18&&Number.isFinite(telemetry.distance)){
   const dir={x:dx/l,y:dy/l},forward=rayToEdge(a,dir,W(),H()),back=rayToEdge(q,{x:-dir.x,y:-dir.y},W(),H());
   if(forward&&back){
    const f=Math.max(0,Math.min(l,(forward.x-a.x)*dir.x+(forward.y-a.y)*dir.y));
    const b=Math.max(0,Math.min(l,(back.x-a.x)*dir.x+(back.y-a.y)*dir.y));
    if(f-b>18){const mid=(f+b)/2;mapLabel(distanceLabel(telemetry.distance),a.x+dir.x*mid,a.y+dir.y*mid-9);}
   }
  }
  ctx.beginPath();ctx.arc(a.x,a.y,6,0,Math.PI*2);ctx.fillStyle='#27383a';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke();
  ctx.save();ctx.font='bold 8px system-ui';ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('H',a.x,a.y+.5);ctx.restore();
 }
 if(telemetry.status==='ended')return;
 const dir=headingVector(Number.isFinite(p.heading)?p.heading:0);
 const edge=rayToEdge(q,dir,W(),H());
 if(edge){segment(q,edge,'#10262bb0',3);segment(q,edge,'#8cecff',1.35);}
 // Finite view boundaries; their angle comes from the actual simulated camera attitude.
 const reach=Math.min(200,Math.max(38,Math.min(W(),H())*.36));
 for(const v of cameraEdges(p,telemetry.horizontalFov)){
  const end={x:q.x+v.x*reach,y:q.y+v.y*reach};
  segment(q,end,'#10262b99',2.5);segment(q,end,'#a9e4e3d9',1.1);
 }
}
function aircraftMarker(p,own=false,ended=false){
 if(!p||![p.x,p.z].every(Number.isFinite))return;
 const q=screen(p.x,p.z);if(q.x< -105||q.x>W()+105||q.y< -40||q.y>H()+40)return;
 ctx.save();ctx.translate(q.x,q.y);ctx.rotate(Number.isFinite(p.heading)?p.heading:0);
 // Original fixed-wing silhouette; screen-sized, same geometry for every player.
 ctx.beginPath();ctx.moveTo(0,-13);ctx.lineTo(2,-8);ctx.lineTo(2,-3);ctx.lineTo(12,2);ctx.lineTo(12,5);ctx.lineTo(2,3);ctx.lineTo(1.7,9);ctx.lineTo(5,11);ctx.lineTo(5,13);ctx.lineTo(0,11.5);ctx.lineTo(-5,13);ctx.lineTo(-5,11);ctx.lineTo(-1.7,9);ctx.lineTo(-2,3);ctx.lineTo(-12,5);ctx.lineTo(-12,2);ctx.lineTo(-2,-3);ctx.lineTo(-2,-8);ctx.closePath();ctx.lineJoin='round';ctx.lineWidth=2.8;ctx.strokeStyle='#122129';ctx.stroke();ctx.fillStyle=ended?'#e9a797':own?'#79e6ff':'#f3e9c5';ctx.fill();ctx.restore();
 mapLabel(mapName(p.name),q.x,q.y-22,own?'#b5f5ff':'#f7efda');mapLabel(coordinateLabel(p),q.x,q.y+22);
}
function drawAircraft(){
 drawOwnGuides();
 for(const p of telemetry?.aircraft??[])aircraftMarker(p);
 if(telemetry?.state)aircraftMarker({...telemetry.state,name:telemetry.name},true,telemetry.status==='ended');
}
function drawSpawns(){
 for(const m of lobbySpots){
  if(!m||![m.x,m.z].every(Number.isFinite))continue;
  const p=screen(m.x,m.z);if(p.x<0||p.x>W()||p.y<0||p.y>H())continue;
  const color=m.self||$('mapWatchPilot').value===m.id?'#f9eb49':m.live?'#67e5ed':'#e7efef';
  ctx.save();ctx.translate(p.x,p.y);ctx.lineWidth=2;ctx.strokeStyle='#14232d';ctx.fillStyle=color;
  ctx.beginPath();
  if(m.live)ctx.arc(0,0,5,0,Math.PI*2);
  else{ctx.moveTo(0,-7);ctx.lineTo(7,0);ctx.lineTo(0,7);ctx.lineTo(-7,0);ctx.closePath();}
  ctx.fill();ctx.stroke();ctx.restore();
  const label=(m.self?'我':mapName(m.name))+(m.host?' · 房主':'')+(m.live?' · 飞行中':' · 起飞点');
  mapLabel(label,p.x,p.y-15,color);
 }
 if(!pickEnabled||!keyboardMarker||document.activeElement!==cv)return;
 const p=screen(keyboardMarker.x,keyboardMarker.z);
 segment({x:p.x-10,y:p.y},{x:p.x+10,y:p.y},'#f9eb49',2);
 segment({x:p.x,y:p.y-10},{x:p.x,y:p.y+10},'#f9eb49',2);
}
function selectSpawn(p){
 if(!pickEnabled||!world)return;
 const x=Math.round(p.x),z=Math.round(p.z);
 if(contains(world,x,z))relay('pick',{x,z});
 else relay('outside');
}
if(lobbyMap){
 cv.addEventListener('focus',redraw);cv.addEventListener('blur',redraw);
 cv.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();relay('back');return;}
  if(!bounds)return;
  if((e.key==='Enter'||e.key===' ')&&pickEnabled){e.preventDefault();selectSpawn(keyboardMarker??center);return;}
  const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]},direction=directions[e.key];
  if(!direction)return;e.preventDefault();
  const [dx,dz]=direction,units=(e.shiftKey?42:14)/scale();
  const c=keyboardMarker??center;
  keyboardMarker={x:Math.round(Math.max(bounds.minX,Math.min(bounds.maxX-1,c.x+dx*units))),
   z:Math.round(Math.max(bounds.minZ,Math.min(bounds.maxZ-1,c.z+dz*units)))};
  const p=screen(keyboardMarker.x,keyboardMarker.z);
  if(p.x<15||p.x>W()-15||p.y<15||p.y>H()-15)center={...keyboardMarker};
  redraw();
 });
}
function drawPlaces(){
 const occupied=[],sc=scale();
 ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
 const rank={town:0,large:1,village:2,farmstead:3};
 for(const site of sites.slice().sort((a,b)=>(rank[a.type]??4)-(rank[b.type]??4))){
  if(sc<.009&&site.type!=='town'||sc<.025&&['village','farmstead'].includes(site.type)||sc<.065&&site.type==='farmstead')continue;
  const p=screen(site.x,site.z);if(p.x<0||p.x>W()||p.y<0||p.y>H())continue;
  const font=site.type==='town'?12:10;ctx.font='600 '+font+'px system-ui';
  const w=Math.max(ctx.measureText(site.zh).width,ctx.measureText(site.uk).width)+8,h=font*2+5;
  const b={x:p.x-w/2,y:p.y-h/2,w,h};if(occupied.some(a=>b.x<a.x+a.w&&b.x+b.w>a.x&&b.y<a.y+a.h&&b.y+b.h>a.y))continue;occupied.push(b);
  ctx.strokeStyle='#17251ee0';ctx.lineWidth=2.8;ctx.fillStyle='#f1f0dc';ctx.strokeText(site.zh,p.x,p.y-font*.55);ctx.fillText(site.zh,p.x,p.y-font*.55);
  ctx.font='500 '+(font-1)+'px system-ui';ctx.strokeText(site.uk,p.x,p.y+font*.65);ctx.fillText(site.uk,p.x,p.y+font*.65);
 }ctx.restore();
}
function drawMissions(){
 for(const t of round?.targets??[]){
  const p=screen(t.x,t.z);if(p.x<-30||p.x>W()+30||p.y<-30||p.y>H()+30)continue;
  const inactive=t.done||t.closed;
  // The tip marks a fictional check-in waypoint.
  ctx.save();ctx.translate(p.x,p.y);ctx.beginPath();ctx.moveTo(0,0);
  ctx.bezierCurveTo(-4,-7,-10,-11,-10,-19);ctx.arc(0,-19,10,Math.PI,0);ctx.bezierCurveTo(10,-11,4,-7,0,0);ctx.closePath();
  ctx.fillStyle=inactive?'#596963':'#e17827';ctx.fill();ctx.strokeStyle='#182229';ctx.lineWidth=1.7;ctx.stroke();
  ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';ctx.fillText(inactive?'✓':String(t.slot),0,-19);ctx.restore();
 }
}
function updateMissionList(snapshot){
 const targets=(snapshot?.targets??[]).filter(t=>!t.closed);
 round={...snapshot,targets};
 $('missionList').hidden=lobbyMap;
 const signature=JSON.stringify(targets.map(t=>[t.id,t.slot,t.done,t.x,t.z]));
 if(signature===missionSignature)return;
 missionSignature=signature;
 const byId=new Map([...$('missionEntries').children].map(b=>[b.dataset.waypoint,b]));
 const entries=targets.map(t=>{
  let row=byId.get(t.id);
  if(!row){
   row=document.createElement('button');row.type='button';row.dataset.waypoint=t.id;
   row.onclick=()=>{setFollow(false);center={x:t.x,z:t.z};zoom=Math.min(2/baseScale,Math.max(zoom,Math.min(W(),H())/350/baseScale));redraw();};
  }
  const coords='X '+Math.round(t.x)+'  Z '+Math.round(t.z);
  row.textContent=coords;row.setAttribute('aria-label','在地图上查看 '+coords);
  row.classList.toggle('done',t.done);
  return row;
 });
 $('missionEntries').replaceChildren(...entries);redraw();
}
$('missionToggle').onclick=()=>{const rows=$('missionRows');rows.hidden=!rows.hidden;$('missionToggle').setAttribute('aria-expanded',String(!rows.hidden));};
async function pollMissions(){
 if(missionBusy||pairing||!mapActive())return;missionBusy=true;
 const generation=pairGeneration;
 try{const r=await req('/api/missions',{credentials:explicitPair?'omit':'same-origin',headers:token?{Authorization:'Bearer '+token}:{}});if(generation===pairGeneration)updateMissionList(r.round);}
 catch{}finally{missionBusy=false;}
}
function draw(){
 ctx.clearRect(0,0,W(),H());ctx.fillStyle='#26352d';ctx.fillRect(0,0,W(),H());if(!bounds)return;
 const a=screen(bounds.minX,bounds.minZ),b=screen(bounds.maxX,bounds.maxZ),s=world.tileSize,list=visible();
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';if(raster)ctx.drawImage(raster,a.x,a.y,b.x-a.x,b.y-a.y);
 for(const t of list){const im=images.get(key(t.x,t.z));if(!im)continue;im.at=++touch;const p=screen(t.x*s,t.z*s),q=screen((t.x+1)*s,(t.z+1)*s);ctx.drawImage(im.canvas,p.x,p.y,q.x-p.x+.35,q.y-p.y+.35);}
 // Roads and roofs are vectors and stay sharp when zooming, even while a sharper raster is loading.
 ctx.lineJoin='round';ctx.lineCap='round';
 for(const t of list){const v=tiles.get(key(t.x,t.z));if(!v)continue;for(const road of v.roads){
  const w=road.width*scale();if(w<.16)continue;path(road.points);ctx.lineWidth=Math.max(.28,w+Math.min(1.4,scale()*2.2));ctx.strokeStyle='#b7ac9160';ctx.stroke();ctx.lineWidth=Math.max(.23,w);ctx.strokeStyle=road.type===0?'#85847e':road.type===1/3?'#b6ae9c':'#a6977e';ctx.stroke();
 }}
 if(scale()>.045)for(const t of list){const v=tiles.get(key(t.x,t.z));if(v)for(const h of v.buildings)roof(h);}
 drawPlaces();if(lobbyMap)drawSpawns();else{drawRoute();drawMissions();drawAircraft();}
 const units=Math.min(85,W()*.26)/scale(),power=10**Math.floor(Math.log10(units)),n=[1,2,5,10].filter(v=>v*power<=units).pop()||1,m=n*power;
 const sx=10,sy=H()-12;ctx.lineWidth=3.5;ctx.strokeStyle='#15231dcc';ctx.beginPath();ctx.moveTo(sx,sy-4);ctx.lineTo(sx,sy);ctx.lineTo(sx+m*scale(),sy);ctx.lineTo(sx+m*scale(),sy-4);ctx.stroke();ctx.lineWidth=1.6;ctx.strokeStyle='#fff';ctx.stroke();ctx.font='10px system-ui';ctx.fillStyle='#fff';ctx.strokeStyle='#17251c';ctx.lineWidth=2.4;const text=m>=1000?m/1000+' km':m+' m';ctx.strokeText(text,sx,sy-7);ctx.fillText(text,sx,sy-7);
}
function updateDraft(){if(!world)return;try{localStorage.setItem('sky.ground.draft.'+world.revision,JSON.stringify(points));}catch{}$('undo').disabled=$('clear').disabled=!points.length;redraw();}
$('fit').onclick=fit;$('follow').onclick=()=>{if(!telemetry?.state)return;setFollow(!following);if(following){center={x:telemetry.state.x,z:telemetry.state.z};redraw();}};
$('add').onclick=()=>{drawing=!drawing;$('add').setAttribute('aria-pressed',String(drawing));cv.classList.toggle('drawing',drawing);};
$('undo').onclick=()=>{points.pop();updateDraft();};$('clear').onclick=()=>{points=[];updateDraft();};
cv.addEventListener('wheel',e=>{if(!bounds)return;e.preventDefault();const r=cv.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,p=local(x,y);zoom=Math.max(.65,Math.min(2/baseScale,zoom*Math.exp(-e.deltaY*.0015)));if(!following||!telemetry?.state){const q=local(x,y);center.x+=p.x-q.x;center.z+=p.z-q.z;}redraw();},{passive:false});
cv.addEventListener('pointerdown',e=>{if(!bounds||e.button!==0)return;cv.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,cx:center.x,cz:center.z,moved:false};});
cv.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>4)drag.moved=true;if(drag.moved){setFollow(false);cv.classList.add('dragging');center.x=drag.cx-dx/scale();center.z=drag.cz-dy/scale();redraw();}});
cv.addEventListener('pointerup',e=>{
 if(!drag)return;
 if(!drag.moved){
  const r=cv.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,p=local(x,y);
  const picked=!drawing&&pickWatchMarker(x,y);
  if(!picked&&lobbyMap){keyboardMarker=p;selectSpawn(p);redraw();}
  else if(!picked&&drawing&&points.length<128&&contains(world,p.x,p.z)){points.push(p);updateDraft();}
 }
 drag=null;cv.classList.remove('dragging');
});
cv.addEventListener('pointercancel',()=>{drag=null;cv.classList.remove('dragging');});
cv.addEventListener('contextmenu',e=>{if(!drawing)return;e.preventDefault();const r=cv.getBoundingClientRect();let nearest=-1,d=13;for(const [i,p] of points.entries()){const q=screen(p.x,p.z),v=Math.hypot(q.x-(e.clientX-r.left),q.y-(e.clientY-r.top));if(v<d){d=v;nearest=i;}}if(nearest>=0){points.splice(nearest,1);updateDraft();}});
async function req(path,options={}){if(location.pathname==="/station/")path="/station"+path;const r=await fetch(path,{...options,signal:AbortSignal.timeout(5000)});if(!r.ok)throw Object.assign(Error('HTTP '+r.status),{status:r.status});return r.json();}
function clearTelemetry(){telemetry=null;$('follow').disabled=true;listWatchables([]);redraw();}
async function poll(){
 if(busy||pairing||!mapActive())return;
 if(explicitPair&&!token){linkMessage='地面站未配对，请从游戏重新打开。';status();return;}busy=true;
 const generation=pairGeneration;
 try{const query=new URLSearchParams();if(trail){query.set('trailId',trail.id);query.set('trailEpoch',String(trail.epoch));query.set('trailCount',String(trail.points.length));}
 const t=await req('/api/telemetry?'+query,{credentials:explicitPair?'omit':'same-origin',headers:token?{Authorization:'Bearer '+token}:{}});if(generation!==pairGeneration)return;if(t.revision!==world.revision){clearTelemetry();linkMessage='世界已切换，请刷新';status();return;}
 telemetry=t;
 const eligible=new Set(t.watchable??[]);
 listWatchables((t.aircraft??[]).filter(p=>eligible.has(p.id)));
 const delta=t.trail;
 if(!delta)trail=null;
 else if(delta.from===0)trail={id:delta.id,epoch:delta.epoch,points:delta.points};
 else if(trail?.id===delta.id&&trail.epoch===delta.epoch&&trail.points.length===delta.from)trail.points.push(...delta.points);
 else trail=null;
 const p=t.state;$('follow').disabled=!p;
 const focus=nextFlightFocus(focusedFlight,t);focusedFlight=focus.id;
 if(focus.focus){setFollow(true);zoom=Math.max(zoom,Math.min(W(),H())/3500/baseScale);center={x:p.x,z:p.z};}
 if(p&&following&&!drag)center={x:p.x,z:p.z};
 linkMessage=t.status==='ended'?'飞行结束':!p||t.status==='held'?'等待起飞':'';status();redraw();
 }catch(e){if(generation!==pairGeneration)return;clearTelemetry();linkMessage=e.status===401?(explicitPair?'已解除配对，请从游戏重新打开。':'等待起飞…'):'连接中断';status();if(e.status===401){token=null;trail=null;focusedFlight=null;try{sessionStorage.removeItem('sky.ground.token');}catch{}}}finally{busy=false;}
}
let maintenanceRead=false;
async function groundMaintenance(){
 const badge=$('groundMaintenance');
 if(lobbyMap||maintenanceRead||!mapActive())return;
 maintenanceRead=true;
 try{
  const s=await req('/api/server-status');
  const minutes=Math.max(0,Math.min(5,Math.ceil((s.deadline-s.serverTime)/60000)));
  badge.hidden=s.status!=='maintenance';
  const message=minutes?'服务器维护 · '+minutes+' 分钟后下线':'服务器维护 · 游戏会话已到期';
  if(!badge.hidden&&badge.textContent!==message)badge.textContent=message;
 }catch{badge.hidden=true}finally{maintenanceRead=false}
}
async function pairFromHash(){
 const code=new URLSearchParams(location.hash.slice(1)).get('pair');
 if(!code)return;
 history.replaceState(null,'',location.pathname+location.search);
 const generation=++pairGeneration;pairing=true;token=null;trail=null;focusedFlight=null;
 clearTelemetry();updateMissionList(null);linkMessage='正在配对…';status();
 try{sessionStorage.removeItem('sky.ground.token');}catch{}
 try{
  const r=await req('/api/pair',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});
  if(generation!==pairGeneration)return;
  token=r.token;linkMessage='等待起飞…';
  try{sessionStorage.setItem('sky.ground.token',token);}catch{}
 }catch{if(generation===pairGeneration)linkMessage='配对失败，请从游戏重新打开。';}
 finally{
  if(generation===pairGeneration){pairing=false;status();if(token){void poll();void pollMissions();}}
 }
}
setInterval(()=>{if(mapActive())renderWorldClock();},250);
setInterval(sampleWorldClock,5000);void sampleWorldClock();
try{
 ({world,sites}=await req(lobbyMap?'/api/team/map':'/api/world'));sites=sites||[];bounds=mapBounds(world);resize();center={x:(bounds.minX+bounds.maxX)/2,z:(bounds.minZ+bounds.maxZ)/2};redraw();
 if(!lobbyMap){
 try{const p=JSON.parse(localStorage.getItem('sky.ground.draft.'+world.revision)||'[]');if(validDraft(world,p))points=p;token=sessionStorage.getItem('sky.ground.token');}catch{}
 updateDraft();$('add').disabled=false;
 addEventListener('hashchange',()=>void pairFromHash());void pairFromHash();
 if(!token&&!linkMessage)linkMessage='等待起飞…';status();
 }else relay('ready');
 worker=new Worker(new URL('./ground-map-worker.mjs',import.meta.url),{type:'module'});
 worker.onmessage=({data:m})=>{
  if(m.kind==='raster'){if(raster)raster.width=raster.height=1;raster=imageFrom(m.data,m.width,m.height);workerReady=true;mapMessage='';}
  else if(m.kind==='tiles'){for(const t of m.tiles)tiles.set(key(t.tx,t.tz),t);}
  else if(m.kind==='detail'){tiles.set(key(m.tx,m.tz),m.geometry);cacheTile(m);request=null;}
  else if(m.kind==='detail-error'){failed.add(key(m.tx,m.tz)+':'+m.size);request=null;console.warn('Aerial tile:',m.message);}
  else if(m.kind==='error'){mapMessage='地图生成失败';workerReady=false;mapLoadFailed();console.warn(m.message);}
  status();redraw();
 };
 worker.onerror=()=>{workerReady=false;mapMessage='地图生成失败';mapLoadFailed();status();};worker.postMessage({kind:'init',world,compact:lobbyMap,active:mapActive()});
 if(!lobbyMap){setInterval(poll,500);void poll();setInterval(pollMissions,2000);void pollMissions();setInterval(groundMaintenance,2000);void groundMaintenance();}
 addEventListener('resize',()=>{if(mapActive())resize();});
 document.addEventListener('visibilitychange',updateActivity);
}catch(e){mapMessage='地图加载失败';mapLoadFailed();status();console.error(e);}
