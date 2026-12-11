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
export function makeCompass(root){
 const ns='http://www.w3.org/2000/svg';
 const add=(parent,name,attrs,text)=>{const e=document.createElementNS(ns,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!==undefined)e.textContent=text;parent.append(e);return e};
 const svg=add(root,'svg',{viewBox:'0 0 180 180','aria-hidden':'true'});
 const ring=add(svg,'g',{});
 add(ring,'circle',{cx:90,cy:90,r:69,fill:'none',stroke:'currentColor','stroke-opacity':'.22','stroke-width':'.9'});
 const labels=[];
 for(let a=0;a<360;a+=15){
  const mark=add(ring,'g',{transform:'rotate('+a+' 90 90)'});
  add(mark,'path',{d:a%90===0?'M90 15v5':a%45===0?'M90 19v5':'M90 21v3',stroke:'currentColor','stroke-width':a%45===0?2.1:1.4,'stroke-linecap':'round'});
  if(a%90===0){const rad=a*Math.PI/180;labels.push({a,el:add(svg,'text',{x:90+52*Math.sin(rad),y:90-52*Math.cos(rad),'text-anchor':'middle','dominant-baseline':'central','font-size':14,'font-weight':700,fill:'currentColor'},['N','E','S','W'][a/90])})}
 }
 const wind=add(svg,'g',{stroke:'#65bbf5',fill:'none','stroke-linecap':'round','stroke-linejoin':'round','stroke-width':2.6});
 const shaft=add(wind,'path',{d:''});
 const tip=add(wind,'path',{d:''});
 add(svg,'path',{d:'M90 72 L93 75 L93 86 L110 98 L110 103 L94 97 L94 108 L101 113 L101 117 L90 113 L79 117 L79 113 L86 108 L86 97 L70 103 L70 98 L87 86 L87 75 Z',fill:'currentColor'});
 add(svg,'path',{d:'M85 10 L90 16 L95 10',fill:'none',stroke:'currentColor','stroke-width':1.5});
 const headingText=add(svg,'text',{x:90,y:42,'text-anchor':'middle','font-size':10,fill:'currentColor','font-weight':600},'000°');
 const windText=add(svg,'text',{x:90,y:169,'text-anchor':'middle','font-size':11,fill:'#65bbf5','font-weight':600},'—');
 let from=0,speed=0,target=null,heading=0,first=true;
 function setWeather(w){
  if(w&&Number.isFinite(w.fromDeg)&&Number.isFinite(w.speedMs)&&w.speedMs>=0){target=w;if(first){from=w.fromDeg;speed=w.speedMs;first=false}}
 }
 function update(q,dt,visible){
  root.hidden=!visible;if(!visible)return;
  const hd=compassHeading(q);if(hd!==null)heading=hd;
  ring.setAttribute('transform','rotate('+(-heading)+' 90 90)');
  for(const {a,el} of labels){const r=(a-heading)*Math.PI/180;el.setAttribute('x',90+52*Math.sin(r));el.setAttribute('y',90-52*Math.cos(r))}
  headingText.textContent=String(Math.round(heading)%360).padStart(3,'0')+'°';
  wind.style.display=target?'':'none';
  if(target){
   const f=1-Math.exp(-Math.max(0,dt)*4);from=smoothAngle(from,target.fromDeg,f);speed+=(target.speedMs-speed)*f;
   // The blue arrow points inward from the source bearing (wind FROM).
   const y=90-Math.min(58,25+speed*7);
   wind.setAttribute('transform','rotate('+relativeBearing(from,heading)+' 90 90)');
   shaft.setAttribute('d','M90 '+y+' V66');
   tip.setAttribute('d','M85 60 L90 66 L95 60');
   windText.textContent=speed.toFixed(1)+' m/s';
  }
 }
 return {setWeather,update};
}
