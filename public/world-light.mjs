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
// rate: game milliseconds per real millisecond, from the server (1 real time, 48 = a day in 30 minutes).
export function clockFromSample(serverMs,start,end,rate=1){if(![serverMs,start,end,rate].every(Number.isFinite)||end<start||rate<0)throw Error('Invalid clock sample');const anchor=serverMs+(end-start)/2*rate;return now=>anchor+(now-end)*rate;}

// Takeoff and ground-station displays use the same offset as the visual sun.
function localSecond(epochMs){
 if(!Number.isFinite(epochMs))return null;
 const second=Math.floor((epochMs+WORLD_OFFSET_MINUTES*60000)/1000);
 return ((second%86400)+86400)%86400;
}
export function worldClockLabel(epochMs,seconds=false){
 const t=localSecond(epochMs);
 if(t===null)return seconds?'--:--:--':'--:--';
 const two=v=>String(v).padStart(2,'0');
 const hm=two(Math.floor(t/3600))+':'+two(Math.floor(t/60)%60);
 return seconds?hm+':'+two(t%60):hm;
}
export function nightVisionAt(epochMs){
 const t=localSecond(epochMs);
 return t!==null&&(t>=18*3600||t<6*3600);
}
// A presentation code, not the physics engine's wind/atmospheric state.
const VISUAL_WEATHER_LABELS=Object.freeze({clear:'晴'});
export function visualWeatherLabel(condition){
 return Object.hasOwn(VISUAL_WEATHER_LABELS,condition)?VISUAL_WEATHER_LABELS[condition]:'—';
}
export function createWorldViewClock({maxAgeMs=15000}={}){
 let sample=null;
 return {
  update(data,start,end){
   if(!data||!['running','real','frozen'].includes(data.mode)||!Number.isFinite(data.epochMs)||
      !Number.isFinite(data.rate)||data.rate<0||sample&&end<sample.received) return false;
   const at=clockFromSample(data.epochMs,start,end,data.mode==='frozen'?0:data.rate);
   sample={at,received:end,mode:data.mode,visualWeather:data.visualWeather??'clear'};
   return true;
  },
  // A stale sample may keep the scenery moving, but it cannot claim a synchronized display or automatic mode.
  read(now){return sample&&now>=sample.received&&now-sample.received<=maxAgeMs?
    {epochMs:sample.at(now),mode:sample.mode,visualWeather:sample.visualWeather}:null;},
  epoch(now){return sample?sample.at(now):Date.now();}
 };
}
