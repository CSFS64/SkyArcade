import {mapBounds,mapWorld,mapColor,mapTile} from './ground-map.mjs';
self.onmessage=({data:w})=>{try{
 const b=mapBounds(w),n=640,data=new Uint8ClampedArray(n*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const p=mapWorld(b,x+.5,y+.5,n,n),c=mapColor(w,p.x,p.z);data.set([...c,255],(y*n+x)*4);}
 self.postMessage({kind:'raster',width:n,height:n,data},[data.buffer]);
 if(w.generator==='fictional-rolling-v1'){let batch=[];for(let z=w.bounds.minZ;z<=w.bounds.maxZ;z++)for(let x=w.bounds.minX;x<=w.bounds.maxX;x++){batch.push(mapTile(w,x,z));if(batch.length===8){self.postMessage({kind:'tiles',tiles:batch});batch=[];}}if(batch.length)self.postMessage({kind:'tiles',tiles:batch});}
 self.postMessage({kind:'done'});
}catch(e){self.postMessage({kind:'error',message:String(e.message||e)});}};
