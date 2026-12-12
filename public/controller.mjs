// Local controller preferences for the existing civilian flight game.
export const DEFAULTS=Object.freeze({device:'',mode:'mouse',roll:{axis:2,invert:false,sensitivity:1},pitch:{axis:3,invert:true,sensitivity:1},yaw:{axis:0,invert:true,sensitivity:1},deadzone:.13,mouseSensitivity:1,mouseInvertPitch:false,throttleUp:7,throttleDown:6,thermalToggle:-1,thermalPalette:-1,thermalHold:false});
const limit=(n,min,max)=>Math.max(min,Math.min(max,n));
const gain=v=>Number.isFinite(v)?limit(v,.25,2):1;
const integer=(v,lo,hi,fallback)=>Number.isInteger(v)&&v>=lo&&v<=hi?v:fallback;
export function normalizeSettings(input={}){
 const s=input&&typeof input==='object'?input:{};const out={mode:['keyboard','gamepad','mouse'].includes(s.mode)?s.mode:DEFAULTS.mode,mouseSensitivity:gain(s.mouseSensitivity),mouseInvertPitch:s.mouseInvertPitch===true,device:typeof s.device==='string'?s.device.slice(0,400):'',deadzone:Number.isFinite(s.deadzone)?Math.min(.4,Math.max(0,s.deadzone)):DEFAULTS.deadzone};
 for(const k of ['roll','pitch','yaw']){const d=DEFAULTS[k],v=s[k]||{};out[k]={axis:integer(v.axis,-1,31,d.axis),invert:typeof v.invert==='boolean'?v.invert:d.invert,sensitivity:gain(v.sensitivity)};}
 for(const k of ['throttleUp','throttleDown','thermalToggle','thermalPalette'])out[k]=integer(s[k],-1,63,DEFAULTS[k]);
 // thermalHold: the LWIR button is a switch (on while held), for transmitter toggles; otherwise each press toggles.
 out.thermalHold=s.thermalHold===true;return out;
}
export function readAxis(pad,binding,deadzone){const x=pad?.axes?.[binding.axis];if(!Number.isFinite(x))return 0;const a=Math.min(1,Math.abs(x));if(a<=deadzone)return 0;return limit((binding.invert?-1:1)*Math.sign(x)*(a-deadzone)/(1-deadzone)*gain(binding.sensitivity),-1,1);}
export function buttonDown(pad,i){return readButton(pad,i)>=.5;}
export function readButton(pad,i){const x=pad?.buttons?.[i]?.value;return Number.isFinite(x)?Math.min(1,Math.max(0,x)):0;}
export function choosePad(pads,settings){const active=Array.from(pads||[]).filter(p=>p?.connected);return active.find(p=>p.id===settings.device)||(!settings.device?(active.find(p=>p.mapping==='standard')||active[0]):null)||null;}

// Virtual joystick for the existing browser game. No physical-device output.
export function mouseAxes(x,y,width,height,settings={}){
 if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0)return {roll:0,pitch:0};
 const sensitivity=gain(settings.mouseSensitivity);
 const shape=v=>{const a=Math.min(1,Math.abs(v));return a<=.05?0:limit(Math.sign(v)*(a-.05)/.95*sensitivity,-1,1)};
 return {roll:shape((x-width/2)/(width/2)),pitch:shape((height/2-y)/(height/2))*(settings.mouseInvertPitch?-1:1)};
}
export function mixGameInputs(mode,keyboard,pad,mouse){
 const key=k=>Number.isFinite(keyboard?.[k])?keyboard[k]:0;
 const stick=k=>Number.isFinite(pad?.[k])?pad[k]:0;
 const cursor=k=>Number.isFinite(mouse?.[k])?mouse[k]:0;
 const combine=k=>limit(key(k)+(mode==='gamepad'?stick(k):mode==='mouse'&&k!=='yaw'?cursor(k):0),-1,1);
 return {aileron:combine('roll'),elevator:combine('pitch'),rudder:combine('yaw')};
}

export function automaticInputMode(pads){return Array.from(pads||[]).some(p=>p?.connected)?'gamepad':'mouse';}
