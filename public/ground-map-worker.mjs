import {mapBounds,mapWorld,mapColor,mapTile,makeAerialTile,OVERVIEW_SIZE} from './ground-map.mjs';
let world=null,tiles=[],index=0,generation=0,overview=null;
function overviewRows(job,count){
 const {w,b,n,data}=job;
 for(let y=job.row,end=Math.min(n,job.row+count);y<end;y++,job.row++)for(let x=0;x<n;x++){const p=mapWorld(b,x+.5,y+.5,n,n),c=mapColor(w,p.x,p.z),i=(y*n+x)*4;data[i]=c[0];data[i+1]=c[1];data[i+2]=c[2];data[i+3]=255;}
}
function makeOverview(w,n){return {w,b:mapBounds(w),n,row:0,data:new Uint8ClampedArray(n*n*4)};}
function publish(job){self.postMessage({kind:'raster',width:job.n,height:job.n,data:job.data},[job.data.buffer]);}
function nextBatch(g){
 if(g!==generation)return;
 try{
  // Yield between small batches; detailed viewport requests can run between these jobs.
  if(overview){overviewRows(overview,24);if(overview.row===overview.n){publish(overview);overview=null;}}
  const batch=[];for(let n=0;n<6&&index<tiles.length;n++,index++){const [x,z]=tiles[index];batch.push(mapTile(world,x,z));}
  if(batch.length)self.postMessage({kind:'tiles',tiles:batch});
  if(overview||index<tiles.length)setTimeout(()=>nextBatch(g),0);else self.postMessage({kind:'done'});
 }catch(e){self.postMessage({kind:'error',message:String(e.message||e)});}
}
self.onmessage=({data:m})=>{
 try{
  if(m.kind==='init'){
   world=m.world;const g=++generation,preview=makeOverview(world,384);overviewRows(preview,preview.n);publish(preview);
   overview=makeOverview(world,m.compact?768:OVERVIEW_SIZE);tiles=[];index=0;
   if(!m.compact&&world.generator==='fictional-rolling-v1')for(let z=world.bounds.minZ;z<=world.bounds.maxZ;z++)for(let x=world.bounds.minX;x<=world.bounds.maxX;x++)tiles.push([x,z]);
   setTimeout(()=>nextBatch(g),0);
  }else if(m.kind==='detail'&&world){
   const {tx,tz,size}=m,geometry=mapTile(world,tx,tz),a=makeAerialTile(world,tx,tz,size);
   self.postMessage({kind:'detail',tx,tz,size:a.size,data:a.data,geometry},[a.data.buffer]);
  }
 }catch(e){self.postMessage({kind:m.kind==='detail'?'detail-error':'error',tx:m.tx,tz:m.tz,size:m.size,message:String(e.message||e)});}
};
