// Far-distance building proxies: walls and a gable or flat roof per box, coloured like the real
// building. Every building of a far tile goes into two plain arrays (walls, roofs), i.e. two draws.
// Pure data in, numbers out; no Three.js here.
const linear=hex=>[(hex>>16)&255,(hex>>8)&255,hex&255].map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;});
export function makeProxyBuffers(){return {wall:{position:[],normal:[],color:[]},roof:{position:[],normal:[],color:[]}};}
// boxes: [x,z,width,depth,eave,ridge,ridgeAxis,base] in model metres. place: {x,y,z,angle,bottom}:
// model origin in world (relative to the tile origin), yaw like Object3D.rotation.y, and the lowest
// terrain under the footprint so walls reach the ground.
export function appendProxy(out,boxes,place,wallHex,roofHex,tint=1){
 const c=Math.cos(place.angle),s=Math.sin(place.angle),wall=linear(wallHex).map(v=>v*tint),roof=linear(roofHex).map(v=>v*tint);
 const P=(lx,y,lz)=>[place.x+c*lx+s*lz,y,place.z-s*lx+c*lz];
 const N=(nx,ny,nz)=>[c*nx+s*nz,ny,-s*nx+c*nz];
 function tri(buf,col,a,b,d,n){for(const p of [a,b,d]){buf.position.push(...p);buf.normal.push(...n);buf.color.push(...col);}}
 function quad(buf,col,a,b,d,e,n){tri(buf,col,a,b,d,n);tri(buf,col,a,d,e,n);}
 for(const [bx,bz,w,d,eave,ridge=0,axis='x',base=null] of boxes){
  const x0=bx-w/2,x1=bx+w/2,z0=bz-d/2,z1=bz+d/2,y0=base==null?place.bottom:place.y+base,y1=place.y+eave,yr=place.y+ridge;
  // Walls, counter-clockwise seen from outside.
  quad(out.wall,wall,P(x0,y0,z0),P(x0,y1,z0),P(x1,y1,z0),P(x1,y0,z0),N(0,0,-1));
  quad(out.wall,wall,P(x1,y0,z1),P(x1,y1,z1),P(x0,y1,z1),P(x0,y0,z1),N(0,0,1));
  quad(out.wall,wall,P(x0,y0,z1),P(x0,y1,z1),P(x0,y1,z0),P(x0,y0,z0),N(-1,0,0));
  quad(out.wall,wall,P(x1,y0,z0),P(x1,y1,z0),P(x1,y1,z1),P(x1,y0,z1),N(1,0,0));
  if(!(ridge>eave)){quad(out.roof,roof,P(x0,y1,z0),P(x0,y1,z1),P(x1,y1,z1),P(x1,y1,z0),N(0,1,0));continue;}
  const rise=ridge-eave;
  if(axis==='x'){
   const k=Math.hypot(rise,d/2);
   quad(out.roof,roof,P(x0,y1,z0),P(x0,yr,bz),P(x1,yr,bz),P(x1,y1,z0),N(0,(d/2)/k,-rise/k));
   quad(out.roof,roof,P(x1,y1,z1),P(x1,yr,bz),P(x0,yr,bz),P(x0,y1,z1),N(0,(d/2)/k,rise/k));
   tri(out.wall,wall,P(x0,y1,z1),P(x0,yr,bz),P(x0,y1,z0),N(-1,0,0));tri(out.wall,wall,P(x1,y1,z0),P(x1,yr,bz),P(x1,y1,z1),N(1,0,0));
  }else{
   const k=Math.hypot(rise,w/2);
   quad(out.roof,roof,P(x0,y1,z1),P(bx,yr,z1),P(bx,yr,z0),P(x0,y1,z0),N(-rise/k,(w/2)/k,0));
   quad(out.roof,roof,P(x1,y1,z0),P(bx,yr,z0),P(bx,yr,z1),P(x1,y1,z1),N(rise/k,(w/2)/k,0));
   tri(out.wall,wall,P(x0,y1,z0),P(bx,yr,z0),P(x1,y1,z0),N(0,0,-1));tri(out.wall,wall,P(x1,y1,z1),P(bx,yr,z1),P(x0,y1,z1),N(0,0,1));
  }
 }
}
// Proxy for a house or licensed model without an authored proxy: its bounding box with a gable along
// the longer side (flat for apartment blocks).
export function boundsProxy(size,scale,flat){
 const w=size.x*scale,d=size.z*scale,h=size.y*scale;
 return flat?[[0,0,w,d,h,0]]:[[0,0,w,d,h*.58,h,w>=d?'x':'z']];
}
