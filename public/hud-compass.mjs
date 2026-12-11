// Generic north-referenced compass for a fictional game world.
const deg=r=>r*180/Math.PI;
const wrap=d=>((d%360)+360)%360;
export function relativeBearing(from,heading){return wrap(from-heading+180)-180}
export function smoothAngle(current,target,f){return current+relativeBearing(target,current)*f}
export function compassHeading(q){
 // Rotate the camera's local forward (0,0,-1); north is -Z.
 const x=-2*(q.x*q.z+q.w*q.y),z=-(1-2*(q.x*q.x+q.y*q.y));
 return Math.hypot(x,z)>.001?wrap(deg(Math.atan2(x,-z))):null;
}
const ns='http://www.w3.org/2000/svg';
function add(parent,name,attrs,text){
 const e=document.createElementNS(ns,name);
 for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));
 if(text!==undefined)e.textContent=text;
 parent.append(e);return e;
}
export function makeCompass(root){
 const svg=add(root,'svg',{viewBox:'0 0 180 180','aria-hidden':'true'});
 const defs=add(svg,'defs',{});
 const shadow=add(defs,'radialGradient',{id:'compass-shadow'});
 add(shadow,'stop',{offset:'0%','stop-color':'#000','stop-opacity':'.24'});
 add(shadow,'stop',{offset:'65%','stop-color':'#000','stop-opacity':'.17'});
 add(shadow,'stop',{offset:'100%','stop-color':'#000','stop-opacity':0});
 add(svg,'circle',{cx:90,cy:90,r:89,fill:'url(#compass-shadow)'});
 const ring=add(svg,'g',{});
 // Sparse circular scale, with no enclosing stroke or extra numerals.
 for(let a=0;a<360;a+=30){
  const mark=add(ring,'g',{transform:'rotate('+a+' 90 90)'});
  if(a%90===0){
   add(mark,'text',{x:90,y:21,'text-anchor':'middle','dominant-baseline':'central','font-size':15,'font-weight':500,fill:'currentColor'},['N','E','S','W'][a/90]);
   add(mark,'path',{d:'M90 31v3',stroke:'currentColor','stroke-width':1.65,'stroke-linecap':'round'});
  }else add(mark,'path',{d:'M90 21v3',stroke:'currentColor','stroke-width':1.65,'stroke-linecap':'round'});
 }
 // Blue through-centre wind cue. The arrow points downwind; source bearing
 // comes from shared fictional weather. The white aircraft masks the centre.
 const wind=add(svg,'g',{stroke:'#64b6e9',fill:'none','stroke-linecap':'round','stroke-linejoin':'round','stroke-width':2.5,opacity:'.92'});
 const shaft=add(wind,'path',{d:''});
 const tip=add(wind,'path',{d:''});
 const chevron=add(wind,'path',{d:'M84 62 L90 69 L96 62'});
 add(svg,'path',{transform:'translate(90 90) scale(1.16 1.0311111111) translate(-90 -94.5)',d:'M90 72 L93 75 L93 86 L110 98 L110 103 L94 97 L94 108 L101 113 L101 117 L90 113 L79 117 L79 113 L86 108 L86 97 L70 103 L70 98 L87 86 L87 75 Z',fill:'currentColor'});
 let from=0,speed=0,target=null,heading=0,first=true;
 function setWeather(w){
  if(w&&Number.isFinite(w.fromDeg)&&Number.isFinite(w.speedMs)&&w.speedMs>=0){target=w;if(first){from=w.fromDeg;speed=w.speedMs;first=false}}
 }
 function update(q,dt,visible){
  root.hidden=!visible;if(!visible)return;
  const hd=compassHeading(q);if(hd!==null)heading=hd;
  ring.setAttribute('transform','rotate('+(-heading)+' 90 90)');
  wind.style.display=target?'':'none';
  if(target){
   const f=1-Math.exp(-Math.max(0,dt)*4);from=smoothAngle(from,target.fromDeg,f);speed+=(target.speedMs-speed)*f;
   const extent=Math.min(64,34+speed*6);
   const end=90+extent;
   wind.setAttribute('transform','rotate('+relativeBearing(from,heading)+' 90 90)');
   shaft.setAttribute('d','M90 '+(90-extent)+' V'+end);
   tip.setAttribute('d','M84 '+(end-7)+' L90 '+end+' L96 '+(end-7));
   chevron.setAttribute('d','M84 '+(90-extent+3)+' L90 '+(90-extent+10)+' L96 '+(90-extent+3));
   root.setAttribute('aria-label','Heading '+Math.round(heading)%360+' degrees, wind '+speed.toFixed(1)+' metres per second');
  }
 }
 return {setWeather,update};
}

// Generic bank indicator. Its input is the same interpolated attitude as the camera,
// not the aileron command. YXZ matches the server's pose composition.
export function bankDegrees(bank){return Number.isFinite(bank)?bank*180/Math.PI:0}
export function bankFromPose(q){
 if(!q||![q.x,q.y,q.z,q.w].every(Number.isFinite))return null;
 const n=Math.hypot(q.x,q.y,q.z,q.w);if(n<1e-8)return null;
 const x=q.x/n,y=q.y/n,z=q.z/n,w=q.w/n;
 const m21=2*(x*y+w*z),m22=1-2*(x*x+z*z);
 // Euler bank is undefined at vertical pitch; preserve last valid readout.
 if(Math.hypot(m21,m22)<1e-5)return null;
 return -Math.atan2(m21,m22);
}
export const HUD_INTERVAL_MS=100;
export const hudTextDefaults=Object.freeze({top:'SKY',bottom:'ARCADE'});
export function normalizeHudText(value){
 const clean=(v,fallback)=>typeof v==='string'?Array.from(v.replace(/[\r\n\t]/g,' ').trim()).slice(0,20).join(''):fallback;
 return {top:clean(value?.top,hudTextDefaults.top),bottom:clean(value?.bottom,hudTextDefaults.bottom)};
}
export function makeRollIndicator(root){
 // Reference-width drawing coordinates, centred vertically in the viewport.
 const svg=add(root,'svg',{viewBox:'344 500 1229 80','aria-hidden':'true'});
 const cx=958.5,cy=540;
 const fixed=add(svg,'g',{fill:'none','stroke-linecap':'round'});
 const reference='M364 540 H762 M1155 540 H1553';
 add(fixed,'path',{d:reference,stroke:'#00ff10','stroke-width':2.8});
 const center=add(svg,'g',{fill:'none','stroke-linejoin':'round','stroke-linecap':'round'});
 const heart='M958.5 525 C950 518 940 523 940 533 C939 545 950 555 958.5 560 C967 555 978 545 977 533 C977 523 967 518 958.5 525 Z';
 add(center,'path',{d:heart,stroke:'#00ff10','stroke-width':2.8});
 const captions=[];
 for(const x of [563,1354]){
  const common={x,'text-anchor':'middle','font-size':15,'font-weight':700,fill:'#00ff10'};
  captions.push({top:add(svg,'text',{...common,y:535},hudTextDefaults.top),bottom:add(svg,'text',{...common,y:556},hudTextDefaults.bottom)});
 }
 function setText(value){
  const s=normalizeHudText(value);
  for(const pair of captions){pair.top.textContent=s.top;pair.bottom.textContent=s.bottom}
 }
 const moving=add(svg,'g',{fill:'none','stroke-linecap':'round'});
 // Six round-ended segments per side: 19px total length including caps, 4.4px gap.
 for(let i=0;i<6;i++){
  const left=365.9+i*23.4,right=1551.1-i*23.4;
  for(const [side,d] of [['left','M'+left+' 540 h15.2'],['right','M'+right+' 540 h-15.2']]){
   add(moving,'path',{d,stroke:'#00ff10','stroke-width':3.8,'data-bank-segment':side});
  }
 }
 let lastBank=0;
 return {setText,update(pose,visible){
  root.hidden=!visible;if(!visible)return;
  const bank=bankFromPose(pose);if(bank!==null)lastBank=bank;
  const angle=bankDegrees(lastBank);
  moving.setAttribute('transform','rotate('+angle+' '+cx+' '+cy+')');
  root.setAttribute('aria-label','Bank '+angle.toFixed(1)+' degrees');
 }};
}
export function installHudTextSettings(roll){
 const get=id=>document.getElementById(id),dialog=get('hudTextSettings'),key='sky.hud.text.v1';
 let saved=normalizeHudText();try{saved=normalizeHudText(JSON.parse(localStorage.getItem(key)||'null'))}catch{}
 const fill=s=>{get('hudTextTop').value=s.top;get('hudTextBottom').value=s.bottom};
 roll.setText(saved);
 get('openHudTextMenu').onclick=()=>{fill(saved);dialog.showModal()};
 get('hudTextReset').onclick=()=>fill(hudTextDefaults);
 get('hudTextCancel').onclick=()=>dialog.close();
 get('hudTextApply').onclick=()=>{
  saved=normalizeHudText({top:get('hudTextTop').value,bottom:get('hudTextBottom').value});
  roll.setText(saved);try{localStorage.setItem(key,JSON.stringify(saved))}catch{}dialog.close();
 };
 return dialog;
}

// Local, presentation-only layout preferences. No simulation inputs.
const layoutIds=['hudCompass','hudRoll','telemetryPanel'];
const limit=(n,a,b)=>Math.max(a,Math.min(b,n));
export function normalizeHudLayout(input){
 const result={};
 for(const id of layoutIds){
  const item=input?.[id];
  if(item&&[item.x,item.y,item.scale].every(Number.isFinite)){
   result[id]={x:limit(item.x,0,1),y:limit(item.y,0,1),scale:limit(item.scale,.35,2.5)};
  }
 }
 return result;
}
export function fitHudLayout(item,w,h,vw,vh){
 const maxScale=Math.max(.01,Math.min(2.5,(vw-8)/Math.max(1,w),(vh-8)/Math.max(1,h)));
 const scale=limit(item.scale,Math.min(.35,maxScale),maxScale);
 const halfW=w*scale/2,halfH=h*scale/2;
 return {scale,x:limit(item.x*vw,halfW,vw-halfW)/vw,y:limit(item.y*vh,halfH,vh-halfH)/vh};
}
export function installHudLayoutEditor(){
 const key='sky.hud.layout.v1',get=id=>document.getElementById(id),layer=get('hudEditor');
 const names={hudCompass:'Compass / 航向',hudRoll:'Roll / 横滚',telemetryPanel:'Telemetry / 遥测'};
 const roots=Object.fromEntries(layoutIds.map(id=>[id,get(id)]));
 let saved={};try{saved=normalizeHudLayout(JSON.parse(localStorage.getItem(key)||'{}'))}catch{}
 let draft=normalizeHudLayout(saved),active=false,selected=null,drag=null;
 const frames={};
 const clampItem=(id,item)=>fitHudLayout(item,roots[id].offsetWidth,roots[id].offsetHeight,Math.max(1,innerWidth),Math.max(1,innerHeight));
 function apply(){
  for(const id of layoutIds){
   const el=roots[id],s=draft[id];
   if(!s){for(const p of ['left','top','bottom','right','transform'])el.style.removeProperty(p);continue}
   const a=clampItem(id,s);
   el.style.left=a.x*100+'%';el.style.top=a.y*100+'%';el.style.right='auto';el.style.bottom='auto';
   el.style.transform='translate(-50%,-50%) scale('+a.scale+')';
  }
 }
 function refresh(){
  if(!active)return;
  for(const id of layoutIds){
   const r=roots[id].getBoundingClientRect(),f=frames[id];
   const width=Math.max(52,r.width),height=Math.max(42,r.height);
   Object.assign(f.style,{left:r.left+(r.width-width)/2+'px',top:r.top+(r.height-height)/2+'px',width:width+'px',height:height+'px'});
   f.classList.toggle('selected',id===selected);
  }
 }
 function select(id){selected=id;refresh()}
 function startDrag(event,id,corner){
  if(!active||drag||event.button!==0)return;
  event.preventDefault();event.stopPropagation();select(id);
  const r=roots[id].getBoundingClientRect();
  const start=draft[id]?clampItem(id,draft[id]):{x:(r.left+r.width/2)/innerWidth,y:(r.top+r.height/2)/innerHeight,scale:1};
  const cx=r.left+r.width/2,cy=r.top+r.height/2;
  const sx=corner?.includes('e')?1:-1,sy=corner?.includes('s')?1:-1;
  const ax=cx-sx*r.width/2,ay=cy-sy*r.height/2;
  drag={id,corner,pointer:event.pointerId,x:event.clientX,y:event.clientY,start,cx,cy,sx,sy,ax,ay,w:r.width,h:r.height};
  layer.setPointerCapture(event.pointerId);
 }
 function move(event){
  if(!drag||event.pointerId!==drag.pointer)return;
  event.preventDefault();
  const d=drag,dx=event.clientX-d.x,dy=event.clientY-d.y;
  let item;
  if(!d.corner)item={...d.start,x:(d.cx+dx)/innerWidth,y:(d.cy+dy)/innerHeight};
  else{
   const vx=d.sx*d.w,vy=d.sy*d.h;
   const ratio=1+(dx*vx+dy*vy)/Math.max(1,vx*vx+vy*vy);
   const scale=clampItem(d.id,{...d.start,scale:limit(d.start.scale*ratio,.35,2.5)}).scale;
   const factor=scale/d.start.scale;
   item={scale,x:(d.ax+d.sx*d.w*factor/2)/innerWidth,y:(d.ay+d.sy*d.h*factor/2)/innerHeight};
  }
  draft[d.id]=clampItem(d.id,item);apply();refresh();
 }
 function release(event){
  if(!drag||event.pointerId!==drag.pointer)return;
  const pointer=drag.pointer;drag=null;if(layer.hasPointerCapture(pointer))layer.releasePointerCapture(pointer);
 }
 for(const id of layoutIds){
  const f=document.createElement('div');f.className='hud-edit-frame';f.setAttribute('aria-label',names[id]);
  const label=document.createElement('span');label.className='hud-edit-label';label.textContent=names[id];f.append(label);
  f.addEventListener('pointerdown',e=>startDrag(e,id,null));
  for(const corner of ['nw','ne','sw','se']){
   const handle=document.createElement('span');handle.className='hud-edit-handle '+corner;handle.addEventListener('pointerdown',e=>startDrag(e,id,corner));f.append(handle);
  }
  layer.append(f);frames[id]=f;
 }
 layer.addEventListener('pointermove',move);
 layer.addEventListener('pointerup',release);
 layer.addEventListener('pointercancel',release);
 layer.addEventListener('lostpointercapture',release);
 layer.addEventListener('pointerdown',e=>{if(e.target===layer)select(null)});
 function finish(commit){
  if(!active)return;
  if(drag){const pointer=drag.pointer;drag=null;if(layer.hasPointerCapture(pointer))layer.releasePointerCapture(pointer)}
  if(commit){saved=normalizeHudLayout(draft);try{localStorage.setItem(key,JSON.stringify(saved))}catch{}}
  draft=normalizeHudLayout(saved);active=false;layer.hidden=true;document.body.classList.remove('hud-editing');
  apply();
 }
 function open(){
  if(active)return;
  draft=normalizeHudLayout(saved);active=true;selected=null;
  document.body.classList.add('hud-editing');layer.hidden=false;
  roots.hudCompass.hidden=false;roots.hudRoll.hidden=false;
  apply();refresh();
 }
 get('openHudLayoutMenu').onclick=open;
 get('hudLayoutSave').onclick=()=>finish(true);
 get('hudLayoutCancel').onclick=()=>finish(false);
 get('hudLayoutReset').onclick=()=>{draft={};apply();refresh()};
 addEventListener('resize',()=>{apply();refresh()});
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(()=>{apply();refresh()});
  for(const el of Object.values(roots))observer.observe(el);
 }
 apply();
 return {get active(){return active},refresh,cancel:()=>finish(false)};
}
