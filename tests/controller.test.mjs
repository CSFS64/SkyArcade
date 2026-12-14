import {test} from 'node:test';import assert from 'node:assert/strict';import {DEFAULTS,normalizeSettings,readAxis,readButton,choosePad,mouseAxes,mixGameInputs,automaticInputMode,DEFAULT_KEYS,INPUT_ACTIONS,HOLD_ACTIONS,normalizeBinding,eventBinding,actionForBinding,permittedKeyMap,bindingAxis,releaseBinding,bindingLabel} from '../public/controller.mjs';
const pad={id:'F310',connected:true,mapping:'standard',axes:[.6,.3,.8,-.9],buttons:Array.from({length:8},(_,i)=>({value:i===7?.7:0}))};
test('default right stick pitch and roll, reversed left stick yaw',()=>{let s=normalizeSettings();assert.equal(s.roll.axis,2);assert.equal(s.pitch.axis,3);assert.equal(s.yaw.axis,0);assert.ok(readAxis(pad,s.roll,s.deadzone)>0);assert.ok(readAxis(pad,s.pitch,s.deadzone)>0);assert.ok(readAxis(pad,s.yaw,s.deadzone)<0);assert.equal(readButton(pad,s.throttleUp),.7);});
test('remapping and inversion, dead zone, disabled and missing inputs',()=>{let s=normalizeSettings({roll:{axis:1,invert:true},deadzone:.1});assert.ok(readAxis(pad,s.roll,s.deadzone)<0);assert.equal(readAxis({axes:[.05]}, {axis:0,invert:false},.1),0);assert.equal(readAxis(pad,{axis:-1,invert:false},.1),0);assert.equal(readAxis(null,s.roll,.1),0);assert.equal(readButton(null,0),0);});
test('invalid saved settings and JSON round trip',()=>{assert.deepEqual(normalizeSettings(null),normalizeSettings(DEFAULTS));let s=normalizeSettings({deadzone:99,pitch:{axis:999,invert:false},device:'F310'});assert.equal(s.deadzone,.4);assert.equal(s.pitch.axis,3);assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(s))),s);});
test('selected device never silently changes when unplugged',()=>{assert.equal(choosePad([null,pad],normalizeSettings()),pad);assert.equal(choosePad([pad],normalizeSettings({device:'other'})),null);assert.equal(choosePad([{...pad,connected:false}],normalizeSettings()),null);});

test('local sensitivity preserves default response and clamps output',()=>{
 const full={axes:[1]},half={axes:[.5]};
 const binding={axis:0,invert:false};
 assert.equal(readAxis(half,binding,0),.5);
 assert.equal(readAxis(half,{...binding,sensitivity:.5},0),.25);
 assert.equal(readAxis(half,{...binding,sensitivity:2},0),1);
 assert.equal(readAxis(full,{...binding,sensitivity:2,invert:true},0),-1);
 assert.equal(normalizeSettings({roll:{sensitivity:99}}).roll.sensitivity,2);
 assert.equal(normalizeSettings({mouseSensitivity:-1}).mouseSensitivity,.25);
 assert.equal(normalizeSettings({mode:'invalid'}).mode,'mouse');
});
test('mouse virtual joystick centre, corners, inversion and invalid sizes',()=>{
 assert.deepEqual(mouseAxes(500,300,1000,600),{roll:0,pitch:0});
 assert.deepEqual(mouseAxes(510,305,1000,600),{roll:0,pitch:0});
 assert.deepEqual(mouseAxes(1000,0,1000,600),{roll:1,pitch:1});
 assert.deepEqual(mouseAxes(0,600,1000,600),{roll:-1,pitch:-1});
 assert.deepEqual(mouseAxes(1000,0,1000,600,{mouseSensitivity:.5,mouseInvertPitch:true}),{roll:.5,pitch:-.5});
 assert.deepEqual(mouseAxes(10,20,0,0),{roll:0,pitch:0});
});
test('input modes exclude unintended devices and retain keyboard controls',()=>{
 const key={roll:.1,pitch:0,yaw:-.4},pad={roll:.5,pitch:.6,yaw:.8},mouse={roll:.7,pitch:-.5};
 assert.deepEqual(mixGameInputs('keyboard',key,pad,mouse),{aileron:.1,elevator:0,rudder:-.4});
 assert.deepEqual(mixGameInputs('gamepad',key,pad,mouse),{aileron:.6,elevator:.6,rudder:.4});
 const m=mixGameInputs('mouse',key,pad,mouse);assert.ok(Math.abs(m.aileron-.8)<1e-9);assert.equal(m.elevator,-.5);assert.equal(m.rudder,-.4);
});

test('automatic mode uses visible connected gamepads',()=>{assert.equal(automaticInputMode([]),'mouse');assert.equal(automaticInputMode([null,pad]),'gamepad');assert.equal(automaticInputMode([{...pad,connected:false}]),'mouse');});

test('LWIR gamepad bindings default to disabled and round-trip',async()=>{
 const {buttonDown}=await import('../public/controller.mjs');
 const s=normalizeSettings();assert.equal(s.thermalToggle,-1);assert.equal(s.thermalPalette,-1);assert.equal(s.thermalHold,false);
 const t=normalizeSettings({thermalToggle:3,thermalPalette:2,thermalHold:true});assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(t))),t);
 assert.equal(normalizeSettings({thermalToggle:99,thermalHold:'yes'}).thermalToggle,-1);assert.equal(normalizeSettings({thermalHold:'yes'}).thermalHold,false);
 const pad={buttons:[{value:0},{value:.2},{value:.6},{value:1}]};
 assert.equal(buttonDown(pad,3),true);assert.equal(buttonDown(pad,2),true);assert.equal(buttonDown(pad,1),false);assert.equal(buttonDown(pad,-1),false);assert.equal(buttonDown(null,3),false);
});

test('independent complete keymaps and settings persistence',()=>{
 const d=normalizeSettings(),s=normalizeSettings({autoMode:false,mode:'keyboard',keyMaps:{keyboard:{rollLeft:'KeyJ'},mouse:{throttleIncrease:'Mouse0'},gamepad:{paletteNext:'Shift+KeyP'}}});
 assert.equal(d.keyMaps.gamepad.paletteNext,'Shift+KeyT');assert.equal(d.keyMaps.gamepad.paletteAlternate,undefined);
 assert.equal(s.keyMaps.keyboard.rollLeft,'KeyJ');assert.equal(s.keyMaps.mouse.rollLeft,'KeyA');assert.equal(s.keyMaps.mouse.throttleIncrease,'Mouse0');assert.equal(s.keyMaps.gamepad.paletteNext,'Shift+KeyP');
 assert.equal(s.autoMode,false);assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(s))),s);
 for(const mode of ['keyboard','mouse','gamepad'])assert.deepEqual(Object.keys(s.keyMaps[mode]),Object.keys(INPUT_ACTIONS));
});
test('exact LWIR chords do not restart or toggle the wrong mode',()=>{
 const key=(code,shiftKey=false)=>({code,shiftKey});
 for(const mode of ['keyboard','mouse','gamepad']){
  assert.equal(actionForBinding(DEFAULT_KEYS,eventBinding(key('KeyR',true),mode)),null);
  assert.equal(actionForBinding(DEFAULT_KEYS,eventBinding(key('KeyR'),mode)),'restart');
  assert.equal(actionForBinding(DEFAULT_KEYS,eventBinding(key('KeyT',true),mode)),'paletteNext');
  assert.equal(actionForBinding(DEFAULT_KEYS,eventBinding(key('KeyT'),mode)),'thermalSwitch');
 }
 assert.equal(eventBinding({button:3,shiftKey:true},'mouse',true),'Shift+Mouse3');assert.equal(eventBinding({button:3},'keyboard',true),null);assert.equal(bindingLabel('Shift+KeyR'),'Shift+R');
});
test('disabled invalid and duplicate bindings are handled deterministically',()=>{
 const s=normalizeSettings({keyMaps:{keyboard:{rollLeft:null,rollRight:'KeyW'},gamepad:{paletteNext:'Mouse2'}}});
 assert.equal(s.keyMaps.keyboard.rollLeft,null);assert.equal(s.keyMaps.keyboard.rollRight,'KeyW');assert.equal(s.keyMaps.keyboard.pitchUp,null);
 assert.equal(s.keyMaps.gamepad.paletteNext,'Shift+KeyT');assert.equal(normalizeBinding('Shift+Ctrl+KeyM'),'Ctrl+Shift+KeyM');assert.equal(normalizeBinding('Shift+Shift+KeyM'),undefined);assert.equal(normalizeBinding('ShiftLeft'),undefined);
});
test('held keys and mouse release without stuck inputs',()=>{
 const map={...DEFAULT_KEYS,rollRight:'Shift+KeyD',throttleIncrease:'Mouse0'},keys=new Set(['Shift+KeyD','Mouse0','KeyA']);
 assert.equal(bindingAxis(keys,map,'rollRight','rollLeft'),0);assert.equal(bindingAxis(keys,map,'throttleIncrease','throttleDecrease'),1);
 releaseBinding(keys,'ShiftLeft');assert.equal(bindingAxis(keys,map,'rollRight','rollLeft'),-1);releaseBinding(keys,'Mouse0');releaseBinding(keys,'KeyA');assert.equal(keys.size,0);assert.ok(!HOLD_ACTIONS.includes('restart'));
});

test('migrate old accidental Shift+R defaults without losing other custom bindings',()=>{
 const s=normalizeSettings({keyMaps:{keyboard:{paletteNext:'Shift+KeyR',paletteAlternate:'Shift+KeyT',rollLeft:'KeyJ'},mouse:{paletteNext:'Shift+KeyP'},gamepad:{paletteNext:null}}});
 assert.equal(s.keyMaps.keyboard.paletteNext,'Shift+KeyT');assert.equal(s.keyMaps.keyboard.paletteAlternate,undefined);assert.equal(s.keyMaps.keyboard.rollLeft,'KeyJ');assert.equal(s.keyMaps.mouse.paletteNext,'Shift+KeyP');assert.equal(s.keyMaps.gamepad.paletteNext,null);
});

test('new custom palette keys remain configurable after migration',()=>{const s=normalizeSettings({keyMaps:{keyboard:{paletteNext:'Shift+KeyR'}}});assert.equal(s.keyMaps.keyboard.paletteNext,'Shift+KeyR');assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(s))),s);});

test('external view is opt-in for all saved input modes',()=>{
 const prefs=normalizeSettings({keyMaps:{keyboard:{cameraToggle:'KeyV'},mouse:{cameraToggle:'Mouse3'},gamepad:{cameraToggle:'Shift+KeyV'}}});
 for(const [mode,key] of [['keyboard','KeyV'],['mouse','Mouse3'],['gamepad','Shift+KeyV']]){
  const map=prefs.keyMaps[mode];
  assert.equal(actionForBinding(permittedKeyMap(map),key),null);
  assert.equal(actionForBinding(permittedKeyMap(map,false),key),null);
  assert.equal(actionForBinding(permittedKeyMap(map,'true'),key),null);
  assert.equal(actionForBinding(permittedKeyMap(map,true),key),'cameraToggle');
  assert.equal(actionForBinding(map,key),'cameraToggle');
  assert.equal(actionForBinding(permittedKeyMap(map),'KeyT'),'thermalSwitch');
 }
});
