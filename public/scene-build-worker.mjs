import {buildSceneData,sceneTransfers} from './scene-build.mjs';
// Keep one world object per revision so the layout and terrain-height caches survive between jobs.
let world=null;
self.onmessage=({data:m})=>{const start=performance.now();try{if(!world||world.revision!==m.world.revision||m.world.revision===undefined)world=m.world;const data=buildSceneData(m.kind,world,m.tile,m.mask);self.postMessage({id:m.id,data,ms:performance.now()-start},sceneTransfers(m.kind,data));}catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}};
