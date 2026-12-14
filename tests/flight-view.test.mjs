import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('default camera is FPV even when externalView is set; visit permission gates the camera',()=>{
 const src=read('public/main.mjs'),body=src.slice(src.indexOf('function cameraPose(){'),src.indexOf('function initWorld('));
 const pose=new Function('camera','pos','rot','ownAircraft','externalView','externalViewAllowed',body+'\nreturn cameraPose;');
 for(const permission of [false,undefined,true]){
  const moves=[],copy=()=>{},model={visible:false,position:{copy},quaternion:{copy}};
  const camera={position:{copy},quaternion:{copy},translateZ:x=>moves.push(x),translateY:x=>moves.push(x),rotateX:x=>moves.push(x)};
  pose(camera,{}, {},{object:model},true,permission)();
  assert.equal(model.visible,permission===true);assert.equal(moves.length,permission===true?3:0);
 }
 assert.match(src,/externalViewAllowed=health\.externalViewAllowed===true/);
 assert.match(src,/if\(action==='cameraToggle'\)\{\s*if\(!externalViewAllowed\)return/);
 assert.match(src,/if\(action==='cameraToggle'&&!externalViewAllowed\)continue/);
});
test('scenery contact and aircraft assets are shared rather than visit-only',()=>{
 const s=read('server.mjs');
 assert.match(s,/const contacts=world\.generator==='fictional-rolling-v1'\?contactWorker\(world\):null/);
 assert.match(s,/externalViewAllowed:visitMode/);
 assert.match(s,/await contacts\.step\(from,v,cars\)/);
 assert.match(read('public/avatars.mjs'),/loadAsync\('\/assets\/models\/aircraft\/aircraft.glb'\)/);
});
