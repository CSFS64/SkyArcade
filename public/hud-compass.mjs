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
 const ring=add(svg,'g',{});
 // Sparse circular scale, with no enclosing stroke or extra numerals.
 for(let a=0;a<360;a+=30){
  const mark=add(ring,'g',{transform:'rotate('+a+' 90 90)'});
  if(a%90===0){
   add(mark,'text',{x:90,y:21,'text-anchor':'middle','dominant-baseline':'central','font-size':15,'font-weight':800,fill:'currentColor'},['N','E','S','W'][a/90]);
   add(mark,'path',{d:'M90 31v3',stroke:'currentColor','stroke-width':2.5,'stroke-linecap':'round'});
  }else add(mark,'path',{d:'M90 21v3',stroke:'currentColor','stroke-width':2.5,'stroke-linecap':'round'});
 }
 // Blue through-centre wind cue. The arrow points downwind; source bearing
 // comes from shared fictional weather. The white aircraft masks the centre.
 const wind=add(svg,'g',{stroke:'#64b6e9',fill:'none','stroke-linecap':'round','stroke-linejoin':'round','stroke-width':2.5,opacity:'.92'});
 const shaft=add(wind,'path',{d:''});
 const tip=add(wind,'path',{d:''});
 const chevron=add(wind,'path',{d:'M84 62 L90 69 L96 62'});
 add(svg,'path',{d:'M88 51 Q90 46 92 51 L94 68 L94 76 L119 94 L120 100 L95 89 L95 108 L104 116 L104 121 L90 117 L76 121 L76 116 L85 108 L85 89 L60 100 L61 94 L86 76 L86 68 Z',fill:'currentColor'});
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

// A generic bank indicator: fixed reference bars plus rotating dashed bars.
// It is an SVG overlay, not part of the video render or encoding path.
export function bankDegrees(bank){return Number.isFinite(bank)?bank*180/Math.PI:0}
export function makeRollIndicator(root){
 const svg=add(root,'svg',{viewBox:'0 0 1000 540','aria-hidden':'true'});
 const fixed=add(svg,'g',{stroke:'currentColor',fill:'none','stroke-linecap':'round'});
 add(fixed,'path',{d:'M130 270 H380 M620 270 H870','stroke-width':1.8});
 const center=add(svg,'g',{fill:'none',stroke:'currentColor','stroke-width':2.5,'stroke-linejoin':'round'});
 add(center,'path',{d:'M500 254 L514 260 L512 273 Q508 281 500 286 Q492 281 488 273 L486 260 Z'});
 for(const x of [255,745]){
  add(svg,'text',{x,y:266,'text-anchor':'middle','font-size':10,'font-weight':700,fill:'currentColor'},'SKY');
  add(svg,'text',{x,y:283,'text-anchor':'middle','font-size':10,'font-weight':700,fill:'currentColor'},'ARCADE');
 }
 const moving=add(svg,'g',{stroke:'currentColor',fill:'none','stroke-width':3.4,'stroke-linecap':'round','stroke-dasharray':'9 5'});
 add(moving,'path',{d:'M130 270 H215 M785 270 H870'});
 return {update(bank,visible){
  root.hidden=!visible;if(!visible)return;
  const angle=bankDegrees(bank);
  moving.setAttribute('transform','rotate('+angle+' 500 270)');
  root.setAttribute('aria-label','Bank '+angle.toFixed(1)+' degrees');
 }};
}
