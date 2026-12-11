// Fictional landscape's shared visual clock. UTC+2, fixed summer-like sun arc.
export const WORLD_OFFSET_MINUTES=120;
export const DAY_MS=86400000;
const rad=Math.PI/180, clamp=v=>Math.max(0,Math.min(1,v));
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
export function solarState(epochMs){
 const hour=(((epochMs+WORLD_OFFSET_MINUTES*60000)%DAY_MS+DAY_MS)%DAY_MS)/3600000;
 const lat=48*rad,dec=12*rad,h=(hour-12)*15*rad;
 const x=-Math.cos(dec)*Math.sin(h),y=Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(h),z=Math.sin(lat)*Math.cos(dec)*Math.cos(h)-Math.cos(lat)*Math.sin(dec);
 const elevation=Math.asin(y)/rad,day=smooth(-8,9,elevation),direct=smooth(-.8,7,elevation),warm=1-smooth(5,34,elevation),twilight=smooth(-12,-2,elevation)*(1-smooth(0,15,elevation));
 return {hour,direction:[x,y,z],elevation,day,direct,warm,twilight,sunIntensity:direct*(2.9+1.6*smooth(5,24,elevation)),ambient:.035+.30*day};
}
export function worldTimeLabel(hour){const m=Math.floor(hour*60);return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;}
// Midpoint compensation for round-trip latency; use monotonic elapsed time.
export function clockFromSample(serverMs,start,end){if(![serverMs,start,end].every(Number.isFinite)||end<start)throw Error('Invalid clock sample');const anchor=serverMs+(end-start)/2;return now=>anchor+now-end;}
