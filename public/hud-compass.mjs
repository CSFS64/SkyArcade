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
 add(shadow,'stop',{offset:'0%','stop-color':'#000','stop-opacity':'.21'});
 add(shadow,'stop',{offset:'65%','stop-color':'#000','stop-opacity':'.16'});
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
export function makeRollIndicator(root){
 const svg=add(root,'svg',{viewBox:'0 0 1000 540','aria-hidden':'true'});
 // Neutral, thin solid reference line, independent of the current attitude.
 const fixed=add(svg,'g',{stroke:'#a8b9aa',fill:'none','stroke-linecap':'round'});
 add(fixed,'path',{d:'M133 270 H378 M622 270 H867','stroke-width':1.25});
 const center=add(svg,'g',{fill:'none',stroke:'#83d28a','stroke-width':2.4,'stroke-linejoin':'round','stroke-linecap':'round'});
 add(center,'path',{d:'M500 261 C494 254 488 258 488 266 C488 274 496 281 500 284 C504 281 512 274 512 266 C512 258 506 254 500 261 Z'});
 for(const x of [255.5,744.5]){
  add(svg,'text',{x,y:267,'text-anchor':'middle','font-size':9.5,'font-weight':600,fill:'#83c58a'},'SKY');
  add(svg,'text',{x,y:280,'text-anchor':'middle','font-size':9.5,'font-weight':600,fill:'#83c58a'},'ARCADE');
 }
 const moving=add(svg,'g',{stroke:'#91cc96',fill:'none','stroke-width':2.9,'stroke-linecap':'round'});
 // Explicit mirrored segments: no auto dash clipping or unequal counts.
 for(let i=0;i<6;i++){
  const left=133+i*14.5,right=867-i*14.5;
  add(moving,'path',{d:'M'+left+' 270 h11.5','data-bank-segment':'left'});
  add(moving,'path',{d:'M'+right+' 270 h-11.5','data-bank-segment':'right'});
 }
 let lastBank=0;
 return {update(pose,visible){
  root.hidden=!visible;if(!visible)return;
  const bank=bankFromPose(pose);if(bank!==null)lastBank=bank;
  const angle=bankDegrees(lastBank);
  moving.setAttribute('transform','rotate('+angle+' 500 270)');
  root.setAttribute('aria-label','Bank '+angle.toFixed(1)+' degrees');
 }};
}
