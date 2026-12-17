import test from 'node:test';
import assert from 'node:assert/strict';
import {fictionalWeather,createWeather} from '../weather.mjs';
import {compassHeading,formatBearing,relativeBearing,smoothAngle,bankDegrees,bankFromPose,normalizeHudText,hudTextDefaults,HUD_INTERVAL_MS,normalizeHudLayout,fitHudLayout,normalizeHudElements,normalizeHudCenterStyle,hudPitchPath,makeRollIndicator} from '../public/hud-compass.mjs';
test('fictional weather is shared, bounded and continuous',()=>{
 let now=0;const weather=createWeather(42,()=>now);assert.deepEqual(weather(),weather());
 now=50;assert.deepEqual(weather(),fictionalWeather(42,0));
 for(let t=0;t<300;t+=.1){
  const a=fictionalWeather(42,t),b=fictionalWeather(42,t+.1);
  assert.ok(a.fromDeg>=0&&a.fromDeg<360);
  assert.ok(a.speedMs>=1.2&&a.speedMs<=4.1);
  assert.ok(Math.abs(Math.hypot(a.northMs,a.eastMs)-a.speedMs)<1e-9);
  assert.ok(Math.hypot(a.northMs-b.northMs,a.eastMs-b.eastMs)<.1);
 }
});
test('compass wraps north and uses camera forward bearing',()=>{
 assert.equal(compassHeading({x:0,y:0,z:0,w:1}),0);
 assert.ok(Math.abs(compassHeading({x:0,y:-Math.SQRT1_2,z:0,w:Math.SQRT1_2})-90)<1e-8);
 assert.equal(relativeBearing(1,359),2);
 assert.equal(relativeBearing(359,1),-2);
 assert.equal(smoothAngle(359,1,.5),360);
});

test('bank display follows radians with positive clockwise roll',()=>{assert.equal(bankDegrees(0),0);assert.ok(Math.abs(bankDegrees(Math.PI/6)-30)<1e-9);assert.ok(Math.abs(bankDegrees(-Math.PI/4)+45)<1e-9);assert.equal(bankDegrees(NaN),0)});

function pose(pitch,heading,bank){
 const a=pitch/2,b=-heading/2,c=-bank/2,s1=Math.sin(a),s2=Math.sin(b),s3=Math.sin(c),c1=Math.cos(a),c2=Math.cos(b),c3=Math.cos(c);
 return {x:s1*c2*c3+c1*s2*s3,y:c1*s2*c3-s1*c2*s3,z:c1*c2*s3-s1*s2*c3,w:c1*c2*c3+s1*s2*s3};
}
test('bank follows server quaternion, including combined pitch and heading',()=>{
 for(const pitch of [-.9,0,.8])for(const heading of [0,.7,3,5.8])for(const bank of [-2.9,-.6,0,.6,2.9]){
  const q=pose(pitch,heading,bank);
  assert.ok(Math.abs(bankFromPose(q)-bank)<1e-9);
  assert.ok(Math.abs(bankFromPose({x:-q.x,y:-q.y,z:-q.z,w:-q.w})-bank)<1e-9);
 }
 assert.equal(bankFromPose(pose(Math.PI/2,0,.5)),null);
 assert.equal(bankFromPose({x:0,y:0,z:0,w:0}),null);
});

test('HUD text supports two independent local labels, including blank lines',()=>{
 assert.deepEqual(normalizeHudText(null),{...hudTextDefaults});
 assert.deepEqual(normalizeHudText({top:'  NORTH  ',bottom:''}),{top:'NORTH',bottom:''});
 assert.equal(normalizeHudText({top:'A'.repeat(30)}).top.length,20);
 assert.equal(normalizeHudText({bottom:'ONE\nTWO'}).bottom,'ONE TWO');
});

test('HUD refresh interval is 100 ms',()=>assert.equal(HUD_INTERVAL_MS,100));

test('local layout preferences validate bounds and preserve aspect ratio',()=>{
 assert.deepEqual(normalizeHudLayout(null),{});
 assert.deepEqual(normalizeHudLayout({hudRoll:{x:4,y:-2,scale:99},bad:{x:0,y:0,scale:1}}),{hudRoll:{x:1,y:0,scale:2.5}});
 assert.deepEqual(normalizeHudLayout({hudCompass:{x:NaN,y:.5,scale:1}}),{});
 const f=fitHudLayout({x:0,y:1,scale:2},100,100,200,100);
 assert.ok(f.scale<=.92);assert.ok(f.x*200>=100*f.scale/2-1e-8);assert.ok(f.y*100<=100-100*f.scale/2+1e-8);
});

test('compass bearings use one decimal and wrap rounded north',()=>{assert.equal(formatBearing(0),'0.0°');assert.equal(formatBearing(123.45),'123.5°');assert.equal(formatBearing(359.99),'0.0°');assert.equal(formatBearing(-.2),'359.8°')});

test('OSD center styles are backward compatible and only cross changes pitch geometry',()=>{
 assert.equal(normalizeHudElements({center:false}).center,false);
 assert.equal(normalizeHudElements({center:false}).centerStyle,'heart');
 assert.equal(normalizeHudCenterStyle('invalid'),'heart');
 for(const style of ['heart','cross','triangle','circle'])assert.equal(normalizeHudElements({centerStyle:style}).centerStyle,style);
 assert.equal(hudPitchPath('heart'),'M459.5 540 H893 M1024 540 H1457.5');
 assert.equal(hudPitchPath('triangle'),hudPitchPath('heart'));
 assert.equal(hudPitchPath('circle'),hudPitchPath('heart'));
 assert.equal(hudPitchPath('cross'),'M459.5 540 H860 M1057 540 H1457.5');
});

test('OSD text visibility defaults on and is independent from the center style',()=>{
 assert.equal(normalizeHudElements(null).text,true);
 assert.equal(normalizeHudElements({centerStyle:'triangle',text:false}).text,false);
 assert.equal(normalizeHudElements({text:'false'}).text,true);
});
test('OSD text can be hidden and restored without changing custom captions',()=>{
 class Element {
  constructor(name){this.name=name;this.attrs={};this.children=[];this.style={};this.textContent=''}
  setAttribute(k,v){this.attrs[k]=String(v)}
  append(e){this.children.push(e)}
 }
 const original=globalThis.document;
 try{
  globalThis.document={createElementNS:(_ns,name)=>new Element(name)};
  const root=new Element('div'),hud=makeRollIndicator(root);
  const group=root.children[0].children.find(e=>e.attrs['data-hud-element']==='text');
  assert.ok(group);assert.equal(group.children.length,4);
  hud.setText({top:'ONE',bottom:'TWO'});
  hud.setElements({text:false,centerStyle:'triangle'});
  assert.equal(group.style.display,'none');
  assert.deepEqual(group.children.map(e=>e.textContent),['ONE','TWO','ONE','TWO']);
  hud.setElements({text:true,centerStyle:'triangle'});
  assert.equal(group.style.display,'');
  assert.deepEqual(group.children.map(e=>e.textContent),['ONE','TWO','ONE','TWO']);
 }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});

test('LWIR colour scale and spot meter are optional, movable OSD items',()=>{
 assert.equal(normalizeHudElements(null).thermalScale,true);assert.equal(normalizeHudElements(null).thermalSpot,false);assert.equal(normalizeHudElements(null).pitch,false);
 assert.equal(normalizeHudElements({thermalSpot:false}).thermalSpot,false);
 assert.deepEqual(normalizeHudLayout({thermalOsd:{x:.9,y:.5,scale:1.2},thermalSpot:{x:.5,y:.5,scale:.8}}),{thermalOsd:{x:.9,y:.5,scale:1.2},thermalSpot:{x:.5,y:.5,scale:.8}});
});
