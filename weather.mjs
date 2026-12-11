// Fictional shared weather for the recreational world. Time is monotonic,
// independent of the visual day/night clock and of individual clients.
const TAU=2*Math.PI;
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
function noise(seed,i){
 let v=(seed+Math.imul(i,0x9e3779b1))|0;
 v=Math.imul(v^(v>>>16),0x21f0aaad);
 v=Math.imul(v^(v>>>15),0x735a2d97);
 return ((v^(v>>>15))>>>0)/4294967296;
}
function curve(seed,t,period){
 const i=Math.floor(t/period),f=t/period-i;
 return mix(noise(seed,i),noise(seed,i+1),smooth(f));
}
export function fictionalWeather(seed,seconds){
 const t=Math.max(0,seconds);
 const from= ((noise(seed,0)*360+(curve(seed^0x21,t,150)-.5)*80+(curve(seed^0x52,t,17)-.5)*12)%360+360)%360;
 const speed=1.2+2.2*curve(seed^0x38,t,95)+.7*curve(seed^0x72,t,7);
 const a=from*TAU/360;
 return {fromDeg:from,speedMs:speed,northMs:-Math.cos(a)*speed,eastMs:-Math.sin(a)*speed};
}
export function createWeather(seed,clock=()=>performance.now()){
 const origin=clock();
 return ()=>fictionalWeather(seed,Math.floor(Math.max(0,clock()-origin)/100)/10);
}
