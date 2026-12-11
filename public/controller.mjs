// Local controller preferences for the existing civilian flight game.
export const DEFAULTS=Object.freeze({device:'',roll:{axis:2,invert:false},pitch:{axis:3,invert:true},yaw:{axis:0,invert:true},deadzone:.13,throttleUp:7,throttleDown:6});
const integer=(v,lo,hi,fallback)=>Number.isInteger(v)&&v>=lo&&v<=hi?v:fallback;
export function normalizeSettings(input={}){
 const s=input&&typeof input==='object'?input:{};const out={device:typeof s.device==='string'?s.device.slice(0,400):'',deadzone:Number.isFinite(s.deadzone)?Math.min(.4,Math.max(0,s.deadzone)):DEFAULTS.deadzone};
 for(const k of ['roll','pitch','yaw']){const d=DEFAULTS[k],v=s[k]||{};out[k]={axis:integer(v.axis,-1,31,d.axis),invert:typeof v.invert==='boolean'?v.invert:d.invert};}
 for(const k of ['throttleUp','throttleDown'])out[k]=integer(s[k],-1,63,DEFAULTS[k]);return out;
}
export function readAxis(pad,binding,deadzone){const x=pad?.axes?.[binding.axis];if(!Number.isFinite(x))return 0;const a=Math.min(1,Math.abs(x));if(a<=deadzone)return 0;return (binding.invert?-1:1)*Math.sign(x)*(a-deadzone)/(1-deadzone);}
export function readButton(pad,i){const x=pad?.buttons?.[i]?.value;return Number.isFinite(x)?Math.min(1,Math.max(0,x)):0;}
export function choosePad(pads,settings){const active=Array.from(pads||[]).filter(p=>p?.connected);return active.find(p=>p.id===settings.device)||(!settings.device?(active.find(p=>p.mapping==='standard')||active[0]):null)||null;}
