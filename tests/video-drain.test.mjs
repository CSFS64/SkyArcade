import test from 'node:test';
import assert from 'node:assert/strict';
import {makeVideoPreview} from '../public/video-preview.mjs';
import {readFileSync} from 'node:fs';
test('signal interruption stops arrivals and displays buffered frames in order before holding the final frame',()=>{
 const originals={document:globalThis.document,Worker:globalThis.Worker,VideoFrame:globalThis.VideoFrame,isSecureContext:globalThis.isSecureContext,performance:globalThis.performance};
 let now=0,worker,draws=[],closed=[];
 const ctx={drawImage(frame){if(frame.id)draws.push(frame.id)},save(){},restore(){},fillRect(){},getImageData(){return {data:new Uint8Array(96*54*4)}}};
 const canvas=()=>({width:1280,height:720,hidden:true,getContext:()=>ctx});
 try{
  Object.assign(globalThis,{document:{createElement:canvas},isSecureContext:true,performance:{now:()=>now},VideoFrame:class{},Worker:class{constructor(){worker=this;}postMessage(){}terminate(){}}});
  const display=canvas(),v=makeVideoPreview(canvas(),display,30);
  v.configure({delay:100,freeze:0,blocks:0});v.capture(now);
  const send=(type,extra={})=>worker.onmessage({data:{generation:1,type,...extra}});
  send('ready');
  const f=(id,t)=>({id,timestamp:t*1000,close(){closed.push(id)}});
  for(const [id,t] of [['a',0],['b',33],['c',66]])send('decoded',{frame:f(id,t)});
  v.stopReceiving();send('decoded',{frame:f('late',90)});
  now=100;v.present(now);assert.deepEqual(draws,['a']);assert.equal(v.drained(),false);
  now=134;v.present(now);assert.deepEqual(draws,['a','b']);
  now=168;v.present(now);assert.deepEqual(draws,['a','b','c']);assert.equal(v.drained(),true);
  now=500;v.present(now);assert.deepEqual(draws,['a','b','c']);assert.equal(v.signalStatus().frozen,true);assert.deepEqual(closed,['late','a','b','c']);
  v.dispose();
 }finally{for(const [k,value] of Object.entries(originals)){if(value===undefined)delete globalThis[k];else globalThis[k]=value;}}
});
test('game over drains receiver before copying and timing the frozen final frame',()=>{
 const main=readFileSync(new URL('../public/main.mjs',import.meta.url),'utf8');
 assert.match(main,/endDrain=true;\s*videoPreview.stopReceiving\(\)/);
 assert.match(main,/videoPreview.present\(now\);\s*if\(!videoPreview.drained\(\)\)return;/);
 assert.match(main,/videoPreview.suspend\(\);endAt=now/);
});
