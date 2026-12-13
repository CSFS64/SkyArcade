import {buildSceneData,sceneTransfers} from './scene-build.mjs';
self.onmessage=({data:m})=>{const start=performance.now();try{const data=buildSceneData(m.kind,m.world,m.tile,m.mask);self.postMessage({id:m.id,data,ms:performance.now()-start},sceneTransfers(m.kind,data));}catch(e){self.postMessage({id:m.id,error:String(e.message||e)});}};
