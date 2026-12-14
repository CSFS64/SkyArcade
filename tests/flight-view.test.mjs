import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('default camera is FPV even when externalView is set; visit permission gates the camera',()=>{
 const src=read('public/main.mjs'),body=src.slice(src.indexOf('function cameraPose(){'),src.indexOf('function initWorld('));
 const pose=new Function('camera','pos','rot','ownAircraft','externalView','externalViewAllowed',body+'\nreturn cameraPose;');
 for(const permission of [false,undefined,true]){
  const moves=[],copies=[],model={visible:false,position:{copy:p=>copies.push(p)},quaternion:{copy(){}}},position={x:4,y:5,z:6};
  const camera={position:{copy:p=>copies.push(p)},quaternion:{copy(){}},translateX:x=>moves.push(['x',x]),translateY:y=>moves.push(['y',y]),translateZ:z=>moves.push(['z',z]),rotateX:x=>moves.push(['pitch',x])};
  pose(camera,position, {},{object:model,fpvMount:[.03,.12,-2.82]},true,permission)();
  assert.equal(model.visible,permission===true);assert.deepEqual(copies,[position,position]);
  assert.deepEqual(moves,permission===true?[['z',8.1],['y',2.15],['pitch',-.22]]:[['x',.03],['y',.12],['z',-2.82]]);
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

test('FPV optical mount comes from the loaded aircraft nose, before the flight preflight',()=>{
 const src=read('public/avatars.mjs'),main=read('public/main.mjs');
 assert.match(src,/new THREE\.Box3\(\)\.setFromObject\(scene,true\)/);
 assert.match(src,/scene\.userData\.fpvMount=\[shaft\.x,shaft\.y,bounds\.min\.z-\.02\]/);
 assert.match(main,/await Promise\.all\(\[scenery\.ready,ownAircraft\.ready\]\);cameraPose\(\)/);
 const body=main.slice(main.indexOf('function cameraPose(){'),main.indexOf('function initWorld('));
 const pose=new Function('camera','pos','rot','ownAircraft','externalView','externalViewAllowed',body+'\nreturn cameraPose;');
 const moves=[],copy=()=>{},model={visible:false,position:{copy},quaternion:{copy}};
 const camera={position:{copy},quaternion:{copy},translateX:x=>moves.push(x),translateY:y=>moves.push(y),translateZ:z=>moves.push(z),rotateX:x=>moves.push(x)};
 pose(camera,{}, {},{object:model,fpvMount:[0,.1,-3]},false,true)();
 assert.equal(model.visible,false);assert.deepEqual(moves,[0,.1,-3]);
});
