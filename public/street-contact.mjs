// Small, world-aligned footprint occlusion for the walking camera. This keeps
// shade from nearby objects even when the occluder has left the screen.
// 8 texels/m and a 6 m recenter threshold leave a guard band outside 24 m.
const WIDTH=64,PPM=8,SIZE=WIDTH*PPM;

// Each source is an oriented rectangle with a soft skirt in metres. Use the
// strongest contribution at joins (adjoining fence panels, stair and plinth).
function stamp(data,ox,oz,x,z,c,s,w,d,spread,weight){
 const dx=x-ox,dz=z-oz,rw=w*.5,rd=d*.5;
 const rx=Math.abs(rw*c)+Math.abs(rd*s)+spread,rz=Math.abs(rw*s)+Math.abs(rd*c)+spread;
 const left=Math.max(0,Math.floor((dx-rx)*PPM)),right=Math.min(SIZE,Math.ceil((dx+rx)*PPM));
 const top=Math.max(0,Math.floor((dz-rz)*PPM)),end=Math.min(SIZE,Math.ceil((dz+rz)*PPM));
 for(let j=top;j<end;j++){
  const b=(j+.5)/PPM-dz;
  for(let i=left;i<right;i++){
   const a=(i+.5)/PPM-dx;
   const u=Math.max(0,Math.abs(a*c-b*s)-rw),v=Math.max(0,Math.abs(a*s+b*c)-rd);
   const falloff=1-(u*u+v*v)/(spread*spread);
   if(falloff<=0)continue;
   const k=j*SIZE+i;
   data[k]=Math.max(data[k],Math.round(255*weight*falloff*falloff));
  }
 }
}

// Match the local contact points in scripts/blender/street-props.py and the
// wheelbase used to seat parked cars. The seat casts less shade than its feet.
function propFootprint(draw,id,x,z,yaw){
 const c=Math.cos(yaw),s=Math.sin(yaw);
 const at=(a,b,w,d,r,k)=>draw(x+c*a+s*b,z-s*a+c*b,c,s,w,d,r,k);
 const feet=(u,v,r)=>{for(const a of [-u,u])for(const b of [-v,v])at(a,b,.08,.08,r,.77);};
 switch(id){
  case 'car':
   at(0,0,1.34,3.53,.74,.73);
   feet(.75,1.3,.33);break;
  case 'bench-plain':
   for(const a of [-.65,.65])at(a,0,.12,.32,.27,.71);
   at(0,0,1.58,.17,.4,.29);break;
  case 'cycle':
   for(const a of [-.53,.53])at(a,-.286,.16,.07,.26,.62);
   break;
  case 'marigolds':at(0,0,2.27,.73,.36,.58);break;
  case 'bench':
   at(0,0,1.46,.21,.48,.32);
   feet(.78,.2,.25);break;
  case 'swing':
   feet(1.75,.95,.31);
   for(const a of [-.75,.75])at(a,0,.38,.14,.43,.18);
   break;
  case 'sandbox':at(0,0,2.46,2.46,.36,.56);break;
  case 'urn':at(0,0,.27,.27,.29,.52);break;
  case 'kiosk':at(0,0,2.66,1.96,.56,.6);break;
  case 'garage-a':case 'garage-b':case 'garage-c':at(0,0,3.2,5.94,.61,.64);break;
 }
}

export function contactField(){
 const data=new Uint8Array(SIZE*SIZE),window=new Float32Array(3),tiles=new Map();
 let dirty=true,previous=[];
 function drop(key){if(tiles.delete(key))dirty=true;}
 function add(key,placed,trees,obstacles){
  const shapes=[];
  for(const [home,{asset}] of placed){
   const c=Math.cos(home.angle),s=Math.sin(home.angle);
   for(const r of asset.baseRects||[]){
    const x=home.x+c*r.x+s*r.z,z=home.z-s*r.x+c*r.z;
    shapes.push([x,z,c,s,r.w,r.d,1.09,.27],[x,z,c,s,r.w,r.d,.38,.58]);
   }
  }
  for(const t of trees){
   const r=Math.min(.34,t.height*.015);
   shapes.push([t.x,t.z,1,0,r,r,r+.36,.7]);
  }
  for(const a of obstacles){
   // Only the thin fence segments and pole bases, never the rectangular
   // clearance volumes reserved for furniture or playground equipment.
   if(a.type==='rect'&&a.hd<=.075)shapes.push([a.x,a.z,a.c,a.s,a.hw*2,.06,.46,.39]);
   if(a.type==='circle'&&a.r<=.35)shapes.push([a.x,a.z,1,0,.16,.16,.31,.62]);
  }
  tiles.set(key,shapes);dirty=true;
 }
 function update(x,z,selected){
  if(!dirty&&Math.abs(x-window[0]-WIDTH/2)<6&&Math.abs(z-window[1]-WIDTH/2)<6&&
     selected.length===previous.length&&selected.every((v,i)=>v===previous[i]))return false;
  previous=selected.slice();dirty=false;
  const ox=Math.round(x/4)*4-WIDTH/2,oz=Math.round(z/4)*4-WIDTH/2;
  data.fill(0);
  const draw=(...args)=>stamp(data,ox,oz,...args);
  for(const shapes of tiles.values())for(const a of shapes){
   const radius=(a[4]+a[5])*.5+a[6];
   if(Math.abs(a[0]-ox-WIDTH/2)<=WIDTH/2+radius&&Math.abs(a[1]-oz-WIDTH/2)<=WIDTH/2+radius)draw(...a);
  }
  for(let i=0;i<selected.length;i+=4)propFootprint(draw,selected[i],selected[i+1],selected[i+2],selected[i+3]);
  window.set([ox,oz,1/WIDTH]);
  return true;
 }
 return {data,size:SIZE,window,add,drop,update};
}

export function makeStreetContact(THREE,range){
 const field=contactField();
 const texture=new THREE.DataTexture(field.data,field.size,field.size,THREE.RedFormat);
 texture.minFilter=texture.magFilter=THREE.LinearFilter;
 texture.needsUpdate=true;
 function receive(material){
  const before=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(sh,r){
   before.call(this,sh,r);
   sh.uniforms.streetContact={value:texture};
   sh.uniforms.streetWindow={value:field.window};
   sh.uniforms.streetRange=range;
   sh.fragmentShader=`uniform sampler2D streetContact; uniform vec3 streetWindow; uniform float streetRange;
   `+sh.fragmentShader.replace('#include <aomap_fragment>',`#include <aomap_fragment>
   {
    float fade=1.-smoothstep(14.,24.,length(vViewPosition)/streetRange);
    if(fade>0.){
     vec2 p=cameraPosition.xz-(vViewPosition*mat3(viewMatrix)).xz;
     float contact=fade*texture2D(streetContact,(p-streetWindow.xy)*streetWindow.z).r;
     reflectedLight.indirectDiffuse*=1.-.74*contact;
     reflectedLight.indirectSpecular*=1.-.67*contact;
     reflectedLight.directDiffuse*=1.-.32*contact;
    }
   }`);
  };
  material.customProgramCacheKey=()=>key+'|street-contact-v1';
  return material;
 }
 return {receive,add:field.add,drop:field.drop,dispose:()=>texture.dispose(),
  update(x,z,list){if(field.update(x,z,list))texture.needsUpdate=true;}};
}
