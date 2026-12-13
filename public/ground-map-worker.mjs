import {mapBounds,mapWorld,mapColor,mapTile,makeAerialTile,OVERVIEW_SIZE} from './ground-map.mjs';
let world=null,tiles=[],index=0,generation=0;
function nextBatch(g){
 if(g!==generation)return;
 try{
  const batch=[];for(let n=0;n<6&&index<tiles.length;n++,index++){const [x,z]=tiles[index];batch.push(mapTile(world,x,z));}
  if(batch.length)self.postMessage({kind:'tiles',tiles:batch});
  if(index<tiles.length)setTimeout(()=>nextBatch(g),0);else self.postMessage({kind:'done'});
 }catch(e){self.postMessage({kind:'error',message:String(e.message||e)});}
}
self.onmessage=({data:m})=>{
 try{
  if(m.kind==='init'){
   world=m.world;const g=++generation,b=mapBounds(world),n=OVERVIEW_SIZE,data=new Uint8ClampedArray(n*n*4);
   for(let y=0;y<n;y++)for(let x=0;x<n;x++){const p=mapWorld(b,x+.5,y+.5,n,n),c=mapColor(world,p.x,p.z),i=(y*n+x)*4;data[i]=c[0];data[i+1]=c[1];data[i+2]=c[2];data[i+3]=255;}
   self.postMessage({kind:'raster',width:n,height:n,data},[data.buffer]);
   tiles=[];index=0;if(world.generator==='fictional-rolling-v1')for(let z=world.bounds.minZ;z<=world.bounds.maxZ;z++)for(let x=world.bounds.minX;x<=world.bounds.maxX;x++)tiles.push([x,z]);
   setTimeout(()=>nextBatch(g),0);
  }else if(m.kind==='detail'&&world){
   const {tx,tz,size}=m,geometry=mapTile(world,tx,tz),a=makeAerialTile(world,tx,tz,size);
   self.postMessage({kind:'detail',tx,tz,size:a.size,data:a.data,geometry},[a.data.buffer]);
  }
 }catch(e){self.postMessage({kind:m.kind==='detail'?'detail-error':'error',tx:m.tx,tz:m.tz,size:m.size,message:String(e.message||e)});}
};
