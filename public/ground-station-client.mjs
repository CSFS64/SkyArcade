import {mapBounds,routeLength,validDraft} from './ground-map.mjs';
import {contains} from './world-pack.mjs';
const $=id=>document.getElementById(id),cv=$('map'),ctx=cv.getContext('2d');
let world,bounds,tiles=[],raster=null,center={x:0,z:0},zoom=1,baseScale=1,points=[],drawing=false,telemetry=null,token=null,busy=false,drag=null,frame=0;
const W=()=>cv.clientWidth,H=()=>cv.clientHeight,scale=()=>baseScale*zoom;
const screen=(x,z)=>({x:(x-center.x)*scale()+W()/2,y:(z-center.z)*scale()+H()/2});
const local=(x,y)=>({x:center.x+(x-W()/2)/scale(),z:center.z+(y-H()/2)/scale()});
const fmt=n=>Number.isFinite(n)?Math.round(n).toLocaleString('zh-CN')+' m':'—';
const types={farmstead:'农庄',village:'村庄',large:'大型村庄',town:'城镇'};
function fit(){if(!bounds)return;center={x:(bounds.minX+bounds.maxX)/2,z:(bounds.minZ+bounds.maxZ)/2};zoom=1;redraw();}
function resize(){const d=Math.min(2,devicePixelRatio||1),w=Math.max(1,W()),h=Math.max(1,H());cv.width=Math.round(w*d);cv.height=Math.round(h*d);ctx.setTransform(cv.width/w,0,0,cv.height/h,0,0);if(bounds)baseScale=Math.min(w/(bounds.maxX-bounds.minX),h/(bounds.maxZ-bounds.minZ))*.94;redraw();}
function redraw(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
function line(pts,color,width){if(!pts.length)return;ctx.beginPath();pts.forEach((p,i)=>{const q=screen(p.x,p.z);if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);});ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();}
function draw(){
 ctx.clearRect(0,0,W(),H());ctx.fillStyle='#253c36';ctx.fillRect(0,0,W(),H());if(!bounds)return;
 const a=screen(bounds.minX,bounds.minZ),b=screen(bounds.maxX,bounds.maxZ);
 if(raster)ctx.drawImage(raster,a.x,a.y,b.x-a.x,b.y-a.y);
 const lo=local(0,0),hi=local(W(),H()),s=world.tileSize;
 for(const t of tiles){
  if((t.tx+1)*s<lo.x||t.tx*s>hi.x||(t.tz+1)*s<lo.z||t.tz*s>hi.z)continue;
  if($('roads').checked)for(const road of t.roads)line(road,'#c7c3a1',Math.max(.65,Math.min(5,scale()*5)));
  if($('buildings').checked&&scale()>.035)for(const h of t.buildings){const p=screen(h.x,h.z);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(-h.angle);ctx.fillStyle='#6f6254';ctx.fillRect(-h.w*scale()/2,-h.d*scale()/2,h.w*scale(),h.d*scale());ctx.restore();}
  if(t.site&&$('sites').checked){const p=screen(t.site.x,t.site.z),large=t.site.type==='town'||t.site.type==='large';if(zoom<2&&!large)continue;ctx.fillStyle=large?'#ebdfb5':'#d5d1b1';ctx.beginPath();ctx.arc(p.x,p.y,large?3.5:2,0,Math.PI*2);ctx.fill();if(zoom>4||large&&zoom>1.5){ctx.font='11px system-ui';ctx.fillStyle='#f5f2da';ctx.fillText(types[t.site.type]+' '+t.tx+','+t.tz,p.x+6,p.y-5);}}
 }
 if(points.length){line(points,'#f5b84c',2);points.forEach((p,i)=>{const q=screen(p.x,p.z);ctx.fillStyle='#f5b84c';ctx.beginPath();ctx.arc(q.x,q.y,7,0,Math.PI*2);ctx.fill();ctx.font='bold 10px system-ui';ctx.textAlign='center';ctx.fillStyle='#18262d';ctx.fillText(String(i+1),q.x,q.y+3);ctx.textAlign='start';});}
 if(telemetry?.station){const q=screen(telemetry.station.x,telemetry.station.z);ctx.strokeStyle='#d8f7ff';ctx.strokeRect(q.x-5,q.y-5,10,10);ctx.fillStyle='#d8f7ff';ctx.font='11px system-ui';ctx.fillText('地面站',q.x+8,q.y-6);}
 if(telemetry?.state){const p=telemetry.state,q=screen(p.x,p.z);ctx.save();ctx.translate(q.x,q.y);ctx.rotate(Number.isFinite(p.heading)?p.heading:0);ctx.fillStyle=telemetry.status==='ended'?'#f0a18d':'#74e4ff';ctx.beginPath();ctx.moveTo(0,-11);ctx.lineTo(7,8);ctx.lineTo(0,4);ctx.lineTo(-7,8);ctx.closePath();ctx.fill();ctx.restore();}
 const units=120/scale(),power=10**Math.floor(Math.log10(units)),n=[1,2,5,10].find(v=>v*power>=units*.6)||10,m=n*power;
 const sx=18,sy=H()-56;ctx.strokeStyle='#eef5fa';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(sx,sy-4);ctx.lineTo(sx,sy);ctx.lineTo(sx+m*scale(),sy);ctx.lineTo(sx+m*scale(),sy-4);ctx.stroke();
 $('scale').textContent=(m>=1000?m/1000+' km':m+' m')+'  |  北 ↑';
}
function updateDraft(){
 if(!world)return;$('length').textContent=fmt(routeLength(points));$('points').replaceChildren();
 points.forEach((p,i)=>{const row=document.createElement('div');row.className='point';const a=document.createElement('span');a.textContent=i+1;const b=document.createElement('span');b.textContent=Math.round(p.x)+', '+Math.round(p.z);const del=document.createElement('button');del.textContent='×';del.setAttribute('aria-label','删除节点 '+(i+1));del.onclick=()=>{points.splice(i,1);updateDraft();};row.append(a,b,del);$('points').append(row);});
 try{localStorage.setItem('sky.ground.draft.'+world.revision,JSON.stringify(points));}catch{}
 $('undo').disabled=$('clear').disabled=!points.length;redraw();
}
$('fit').onclick=fit;$('follow').onclick=()=>{if(telemetry?.state){center={x:telemetry.state.x,z:telemetry.state.z};zoom=Math.max(zoom,8);redraw();}};
$('add').onclick=()=>{drawing=!drawing;$('add').setAttribute('aria-pressed',String(drawing));cv.classList.toggle('drawing',drawing);};
$('undo').onclick=()=>{points.pop();updateDraft();};$('clear').onclick=()=>{points=[];updateDraft();};
for(const id of ['roads','sites','buildings'])$(id).onchange=redraw;
cv.addEventListener('wheel',e=>{if(!bounds)return;e.preventDefault();const r=cv.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,p=local(x,y);zoom=Math.max(.65,Math.min(1500,zoom*Math.exp(-e.deltaY*.0015)));const q=local(x,y);center.x+=p.x-q.x;center.z+=p.z-q.z;redraw();},{passive:false});
cv.addEventListener('pointerdown',e=>{if(!bounds||e.button!==0)return;cv.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,cx:center.x,cz:center.z,moved:false};});
cv.addEventListener('pointermove',e=>{if(!bounds)return;const r=cv.getBoundingClientRect(),p=local(e.clientX-r.left,e.clientY-r.top);$('coords').textContent='X '+Math.round(p.x)+'  Z '+Math.round(p.z);if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>4)drag.moved=true;if(drag.moved){cv.classList.add('dragging');center.x=drag.cx-dx/scale();center.z=drag.cz-dy/scale();redraw();}});
cv.addEventListener('pointerup',e=>{if(!drag)return;if(drawing&&!drag.moved&&points.length<128){const r=cv.getBoundingClientRect(),p=local(e.clientX-r.left,e.clientY-r.top);if(contains(world,p.x,p.z)){points.push(p);updateDraft();}}drag=null;cv.classList.remove('dragging');});
cv.addEventListener('pointercancel',()=>{drag=null;cv.classList.remove('dragging');});
async function req(path,options={}){const r=await fetch(path,{...options,signal:AbortSignal.timeout(5000)});if(!r.ok)throw Object.assign(Error('HTTP '+r.status),{status:r.status});return r.json();}
function clearTelemetry(){telemetry=null;$('follow').disabled=true;for(const id of ['speed','alt','agl','distance'])$(id).textContent='—';redraw();}
async function poll(){
 if(!token||busy)return;busy=true;
 try{const t=await req('/api/telemetry',{headers:{Authorization:'Bearer '+token}});if(t.revision!==world.revision){clearTelemetry();$('connection').textContent='世界已切换，请刷新';return;}
 telemetry=t;const p=t.state;$('connection').textContent='已配对 · '+({active:'飞行中',held:'等待起飞',ended:'飞行结束',idle:'等待飞行'}[t.status]||t.status);
 $('pilot').textContent=t.name||'已连接';$('speed').textContent=p&&Number.isFinite(p.speed)?Math.round(p.speed*3.6)+' km/h':'—';$('alt').textContent=fmt(p?.y);$('agl').textContent=fmt(t.agl);$('distance').textContent=fmt(t.distance);$('follow').disabled=!p;redraw();
 }catch(e){clearTelemetry();$('connection').textContent=e.status===401?'配对失效 · 请从飞行菜单重新打开':'遥测暂时断开';if(e.status===401){token=null;try{sessionStorage.removeItem('sky.ground.token');}catch{}}}finally{busy=false;}
}
try{
 ({world}=await req('/api/world'));bounds=mapBounds(world);resize();fit();
 try{const p=JSON.parse(localStorage.getItem('sky.ground.draft.'+world.revision)||'[]');if(validDraft(world,p))points=p;token=sessionStorage.getItem('sky.ground.token');}catch{}
 updateDraft();$('add').disabled=false;const code=new URLSearchParams(location.hash.slice(1)).get('pair');if(code){history.replaceState(null,'',location.pathname+location.search);token=null;try{sessionStorage.removeItem('sky.ground.token');}catch{}try{({token}=await req('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})}));try{sessionStorage.setItem('sky.ground.token',token);}catch{}}catch{$('connection').textContent='配对失败 · 请从飞行菜单重新打开';}}
 const worker=new Worker('/ground-map-worker.mjs',{type:'module'});worker.onmessage=({data:m})=>{if(m.kind==='raster'){raster=document.createElement('canvas');raster.width=m.width;raster.height=m.height;raster.getContext('2d').putImageData(new ImageData(m.data,m.width,m.height),0,0);}else if(m.kind==='tiles')tiles.push(...m.tiles);else if(m.kind==='done'){$('mapStatus').textContent='地图就绪';worker.terminate();}else if(m.kind==='error'){$('mapStatus').textContent='地图生成失败';worker.terminate();}redraw();};worker.onerror=()=>{$('mapStatus').textContent='地图生成失败';worker.terminate();};worker.postMessage(world);
 setInterval(poll,500);void poll();addEventListener('resize',resize);
}catch(e){$('mapStatus').textContent='世界加载失败：'+e.message;}
