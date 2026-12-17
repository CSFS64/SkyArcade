// Local controller preferences for the existing civilian flight game.
export const DEFAULTS=Object.freeze({device:'',mode:'mouse',roll:{axis:2,invert:false,sensitivity:1},pitch:{axis:3,invert:true,sensitivity:1},yaw:{axis:0,invert:true,sensitivity:1},deadzone:.13,mouseSensitivity:1,mouseInvertPitch:false,throttleUp:7,throttleDown:6,thermalToggle:-1,thermalPalette:-1,thermalHold:false,autoMode:true});
// Configurable browser-game input actions; use physical key codes.
export const INPUT_ACTIONS=Object.freeze({rollLeft:'横滚向左',rollRight:'横滚向右',pitchUp:'抬头',pitchDown:'低头',yawLeft:'左偏航',yawRight:'右偏航',throttleIncrease:'增加油门',throttleDecrease:'减少油门',thermalSwitch:'可见光 / LWIR',paletteNext:'LWIR 调色板',restart:'飞行结束后返回',pause:'飞行菜单',cameraToggle:'机载 / 外部视角'});
export const DEFAULT_KEYS=Object.freeze({rollLeft:'KeyA',rollRight:'KeyD',pitchUp:'KeyW',pitchDown:'KeyS',yawLeft:'KeyQ',yawRight:'KeyE',throttleIncrease:'ArrowUp',throttleDecrease:'ArrowDown',thermalSwitch:'KeyT',paletteNext:'Shift+KeyT',restart:'KeyR',pause:'Escape',cameraToggle:'KeyV'});
export const HOLD_ACTIONS=Object.freeze(Object.keys(INPUT_ACTIONS).slice(0,8));
const modifierCode=/^(?:Control|Alt|Shift|Meta)(?:Left|Right)$/;
const modifiers=['Ctrl','Alt','Shift','Meta'];
export function normalizeBinding(value,mode='keyboard'){
 if(value===null||value==='')return null;
 if(typeof value!=='string'||value.length>80)return undefined;
 const parts=value.split('+'),code=parts.pop();
 if(!/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(code)||modifierCode.test(code)||code==='Unidentified'||(code.startsWith('Mouse')&&(mode!=='mouse'||!/^Mouse[0-4]$/.test(code))))return undefined;
 if(parts.some(p=>!modifiers.includes(p))||new Set(parts).size!==parts.length)return undefined;
 return [...modifiers.filter(p=>parts.includes(p)),code].join('+');
}
export function normalizeKeyMaps(input){
 return Object.fromEntries(['keyboard','mouse','gamepad'].map(mode=>{
  const map={},used=new Set();
  for(const action of Object.keys(INPUT_ACTIONS)){
   let saved=input?.[mode]?.[action];
   // Migrate the mistaken default from the previous two-shortcut version.
   if(action==='paletteNext'&&saved==='Shift+KeyR'&&Object.hasOwn(input?.[mode]||{},'paletteAlternate'))saved=DEFAULT_KEYS.paletteNext;
   const b=normalizeBinding(saved,mode),v=b===undefined?DEFAULT_KEYS[action]:b;
   map[action]=v&&used.has(v)?null:v;if(map[action])used.add(map[action]);
  }return [mode,map];
 }));
}
export function eventBinding(e,mode='keyboard',mouse=false){
 const code=mouse?'Mouse'+e.button:e.code;if(!code||modifierCode.test(code))return null;
 return normalizeBinding([e.ctrlKey?'Ctrl':'',e.altKey?'Alt':'',e.shiftKey?'Shift':'',e.metaKey?'Meta':'',code].filter(Boolean).join('+'),mode)??null;
}
// Keep saved developer bindings intact, but exclude the external camera from normal play.
export function permittedKeyMap(map,externalViewAllowed=false){
 if(externalViewAllowed===true)return map;
 const {cameraToggle,...allowed}=map;return allowed;
}
export function actionForBinding(map,binding){return binding?Object.keys(INPUT_ACTIONS).find(a=>map?.[a]===binding)??null:null;}
export function bindingLabel(binding){
 const names={ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Escape:'Esc',Space:'Space',Mouse0:'鼠标左键',Mouse1:'鼠标中键',Mouse2:'鼠标右键',Mouse3:'鼠标侧键 1',Mouse4:'鼠标侧键 2'};
 return binding?binding.split('+').map(v=>names[v]??v.replace(/^Key([A-Z])$/,'$1').replace(/^Digit([0-9])$/,'$1')).join('+'):'未绑定';
}
export function releaseBinding(keys,code){
 const mod=/^(Control|Alt|Shift|Meta)(?:Left|Right)$/.exec(code)?.[1],name=mod==='Control'?'Ctrl':mod;
 for(const binding of keys){const parts=binding.split('+');if(parts.at(-1)===code||(name&&parts.slice(0,-1).includes(name)))keys.delete(binding);}
}
export function bindingAxis(keys,map,positive,negative){return Number(!!map[positive]&&keys.has(map[positive]))-Number(!!map[negative]&&keys.has(map[negative]));}
const limit=(n,min,max)=>Math.max(min,Math.min(max,n));
const gain=v=>Number.isFinite(v)?limit(v,.25,2):1;
const integer=(v,lo,hi,fallback)=>Number.isInteger(v)&&v>=lo&&v<=hi?v:fallback;
export function normalizeSettings(input={}){
 const s=input&&typeof input==='object'?input:{};const out={mode:['keyboard','gamepad','mouse'].includes(s.mode)?s.mode:DEFAULTS.mode,mouseSensitivity:gain(s.mouseSensitivity),mouseInvertPitch:s.mouseInvertPitch===true,device:typeof s.device==='string'?s.device.slice(0,400):'',deadzone:Number.isFinite(s.deadzone)?Math.min(.4,Math.max(0,s.deadzone)):DEFAULTS.deadzone};
 for(const k of ['roll','pitch','yaw']){const d=DEFAULTS[k],v=s[k]||{};out[k]={axis:integer(v.axis,-1,31,d.axis),invert:typeof v.invert==='boolean'?v.invert:d.invert,sensitivity:gain(v.sensitivity)};}
 for(const k of ['throttleUp','throttleDown','thermalToggle','thermalPalette'])out[k]=integer(s[k],-1,63,DEFAULTS[k]);
 // thermalHold: the LWIR button is a switch (on while held), for transmitter toggles; otherwise each press toggles.
 out.thermalHold=s.thermalHold===true;out.autoMode=s.autoMode!==false;out.keyMaps=normalizeKeyMaps(s.keyMaps);return out;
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
