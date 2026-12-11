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
 add(svg,'circle',{cx:90,cy:90,r:89,fill:'#202020','fill-opacity':'.25'});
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
 add(svg,'path',{transform:'translate(90 90) scale(1.16) translate(-90 -90)',d:'M90 72 L93 75 L93 86 L110 98 L110 103 L94 97 L94 108 L101 113 L101 117 L90 113 L79 117 L79 113 L86 108 L86 97 L70 103 L70 98 L87 86 L87 75 Z',fill:'currentColor'});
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
 const svg=add(root,'svg',{viewBox:'0 0 1917 1080','aria-hidden':'true'});
 const cx=958.5,cy=540;
 const fixed=add(svg,'g',{fill:'none','stroke-linecap':'round'});
 const reference='M364 540 H762 M1155 540 H1553';
 add(fixed,'path',{d:reference,stroke:'#091608','stroke-width':6});
 add(fixed,'path',{d:reference,stroke:'#879284','stroke-width':2.8});
 const center=add(svg,'g',{fill:'none','stroke-linejoin':'round','stroke-linecap':'round'});
 const heart='M958.5 525 C950 518 940 523 940 533 C939 545 950 555 958.5 560 C967 555 978 545 977 533 C977 523 967 518 958.5 525 Z';
 add(center,'path',{d:heart,stroke:'#103812','stroke-width':8});
 add(center,'path',{d:heart,stroke:'#85d18a','stroke-width':4});
 const captions=[];
 for(const x of [563,1354]){
  const common={x,'text-anchor':'middle','font-size':15,'font-weight':700,fill:'#7fca7d',stroke:'#112b12','stroke-width':1.6,'stroke-linejoin':'round','paint-order':'stroke fill'};
  captions.push({top:add(svg,'text',{...common,y:535},hudTextDefaults.top),bottom:add(svg,'text',{...common,y:556},hudTextDefaults.bottom)});
 }
 function setText(value){
  const s=normalizeHudText(value);
  for(const pair of captions){pair.top.textContent=s.top;pair.bottom.textContent=s.bottom}
 }
 const moving=add(svg,'g',{fill:'none','stroke-linecap':'butt'});
 // Six rectangular segments per side: 19px length, 4.4px gap.
 for(let i=0;i<6;i++){
  const left=364+i*23.4,right=1553-i*23.4;
  for(const [side,d] of [['left','M'+left+' 540 h19'],['right','M'+right+' 540 h-19']]){
   add(moving,'path',{d,stroke:'#133a16','stroke-width':8});
   add(moving,'path',{d,stroke:'#a1d8a4','stroke-width':3.8,'data-bank-segment':side});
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
