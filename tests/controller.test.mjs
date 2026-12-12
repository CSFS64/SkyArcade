import {test} from 'node:test';import assert from 'node:assert/strict';import {DEFAULTS,normalizeSettings,readAxis,readButton,choosePad,mouseAxes,mixGameInputs,automaticInputMode} from '../public/controller.mjs';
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
