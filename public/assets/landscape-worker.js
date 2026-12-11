import { makeArt } from './landscape-art.js';
self.onmessage=({data:{id,world,x,z,lod}})=>{try{const art=makeArt(world,x,z,lod);self.postMessage({id,...art},[art.bytes.buffer,art.mask.buffer,art.print.buffer]);}catch(e){self.postMessage({id,error:String(e?.message||e)});}};
