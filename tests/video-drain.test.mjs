import test from 'node:test';
import assert from 'node:assert/strict';
import {makeVideoPreview} from '../public/video-preview.mjs';
import {readFileSync} from 'node:fs';
function scenario(fn){
 const originals={document:globalThis.document,Worker:globalThis.Worker,VideoFrame:globalThis.VideoFrame,isSecureContext:globalThis.isSecureContext,performance:globalThis.performance};
 const rng=Math.random;let now=0,worker,draws=[],closed=[],sent=[];
 const ctx={drawImage(frame){if(frame.id)draws.push(frame.id)},save(){},restore(){},fillRect(){},getImageData(){return {data:new Uint8Array(96*54*4)}}};
 const canvas=()=>({width:1280,height:720,hidden:true,getContext:()=>ctx});
 try{
  Object.assign(globalThis,{document:{createElement:canvas},isSecureContext:true,performance:{now:()=>now},VideoFrame:class{constructor(source,opts){this.timestamp=opts.timestamp;}close(){}},Worker:class{constructor(){worker=this;}postMessage(m){sent.push(m)}terminate(){}}});
  Math.random=()=>.99;
  const display=canvas(),v=makeVideoPreview(canvas(),display,30);
  const send=(type,extra={})=>worker.onmessage({data:{generation:1,type,...extra}});
  const f=(id,t)=>({id,timestamp:t*1000,close(){closed.push(id)}});
  fn({v,send,f,sent,draws,closed,time:t=>{now=t},start:(settings={})=>{v.configure({delay:100,freeze:0,blocks:0,...settings});v.capture(now);send('ready');}});
  v.dispose();
 }finally{Math.random=rng;for(const [k,value] of Object.entries(originals)){if(value===undefined)delete globalThis[k];else globalThis[k]=value;}}
}
test('contact frame is submitted even with a full mailbox, and delayed decode finishes before freeze',()=>scenario(({v,send,f,sent,draws,closed,time,start})=>{
 start();
 send('decoded',{frame:f('a',0)});
 time(33);v.capture(33);time(66);v.capture(66);
 time(90);assert.equal(v.canReceiveFinal(),true);v.captureFinal(90);
 assert.equal(sent.at(-2).terminal,true);assert.equal(sent.at(-1).type,'flush');
 time(100);v.present(100);assert.deepEqual(draws,['a']);assert.equal(v.drained(),false);
 send('decoded',{frame:f('b',33)});send('decoded',{frame:f('c',66)});send('decoded',{frame:f('contact',90)});
 time(134);v.present(134);time(168);v.present(168);time(202);v.present(202);
 assert.deepEqual(draws,['a','b','c','contact']);assert.equal(v.drained(),false);
 send('drained');assert.equal(v.drained(),true);
 send('decoded',{frame:f('late',220)});time(500);v.present(500);
 assert.deepEqual(draws,['a','b','c','contact']);assert.equal(v.signalStatus().frozen,true);
 assert.deepEqual(closed,['a','b','c','contact','late']);
}));
test('already interrupted link does not synthesize a contact frame or accept late frames',()=>scenario(({v,send,f,sent,draws,time,start})=>{
 start({delay:100,freeze:100});
 time(470);send('decoded',{frame:f('a',470)});time(490);send('decoded',{frame:f('b',490)});
 Math.random=()=>0;time(500);v.present(500);assert.equal(v.canReceiveFinal(),false);
 v.captureFinal(500);assert.equal(sent.some(m=>m.terminal||m.type==='flush'),false);
 send('decoded',{frame:f('late',510)});
 time(570);v.present(570);time(604);v.present(604);
 assert.deepEqual(draws,['a','b']);assert.equal(v.drained(),true);
}));
test('codec flush failure or timeout preserves the already received final picture',()=>scenario(({v,send,f,draws,time,start})=>{
 start();send('decoded',{frame:f('a',0)});v.stopReceiving();
 time(100);v.present(100);assert.equal(v.drained(),false);
 time(3100);assert.equal(v.drained(),true);assert.deepEqual(draws,['a']);assert.equal(v.signalStatus().frozen,true);
}));
test('game over renders only the authoritative contact pose and flushes before timing final freeze',()=>{
 const main=readFileSync(new URL('../public/main.mjs',import.meta.url),'utf8');
 assert.match(main,/endCapture=!!validPose&&!document.hidden&&videoPreview.canReceiveFinal\(\);\s*if\(validPose\)restore\(lastState,true\);\s*if\(!endCapture\)videoPreview.stopReceiving\(\)/);
 assert.match(main,/if\(endCapture\)\{endCapture=false;timedStage\('videoCapture',\(\)=>videoPreview.captureFinal/);
 assert.match(main,/if\(endCapture\)return;\s*videoPreview.present\(now\);\s*if\(!videoPreview.drained\(\)\)return;/);
 assert.match(main,/videoPreview.suspend\(\);endAt=now/);
 assert.doesNotMatch(main,/copyEndFrame\(canvas\)/);
});
test('worker flushes encoder before decoder and terminal frame bypasses ordinary queue pressure',()=>{
 const worker=readFileSync(new URL('../public/video-codec-worker.mjs',import.meta.url),'utf8');
 assert.match(worker,/await enc.flush\(\);[\s\S]*await dec.flush\(\);[\s\S]*type:'drained'/);
 assert.match(worker,/if\(!m.terminal&&\(encoder.encodeQueueSize>=2\|\|decoder.decodeQueueSize>=4\)\)/);
});
