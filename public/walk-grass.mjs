import * as THREE from '/vendor/three.module.js';
import {nearGroundHeight,surfaceAt,fieldAt,villageForTile,hash} from './countryside-layout.mjs';
import {GROUND_AREAS,GROUND_AREAS_VERSION,groundCover} from './ground-areas.mjs';
import {vegetation,contains} from './world-pack.mjs';
import {WIND,WIND_GLSL} from './wind.mjs';
import {THERMAL_CLASS} from './thermal.mjs';
// First person: a dense field of real grass blades around the walker (~26 m), bending in the shared wind.
// Blades are instanced in 8 m patches; a height texture (exact ground, 1 m) and a mask texture (density and
// colour from the surface: meadow, verge, yard; nothing on roads, courts, beds, pavements, driveways or inside
// buildings) are rebuilt around the walker every few metres. Beyond it the regular grass clumps continue.

const PATCH=8,BLADES=2176,GRID=7,TEX=64; // 8 m patches, ~34 blades/m², 7×7 patches, 64 m textures at 1 m

function bladeGeometry(){
 // Four vertices per blade (root pair, mid pair, tip), three triangles; both sides drawn by the material.
 const pos=[],data=[],along=[],index=[];
 for(let b=0;b<BLADES;b++){
  const x=(hash(b,7,91)+hash(b,13,92)*0)*PATCH,z=hash(b,11,93)*PATCH,rnd=hash(b,17,94),h=.22+.42*hash(b,19,95)**1.6,yaw=hash(b,23,96)*Math.PI*2;
  const k=pos.length/3;
  for(const [v,side] of [[0,-1],[0,1],[.55,-1],[.55,1],[1,0]]){pos.push(0,0,0);data.push(x,z,rnd,h);along.push(v,side,yaw,0);}
  // Both windings as front faces: normals point up, so a double-sided material would darken the back.
  index.push(k,k+1,k+3,k,k+3,k+2,k+2,k+3,k+4,k+3,k+1,k,k+2,k+3,k,k+4,k+3,k+2);
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('bladeData',new THREE.Float32BufferAttribute(data,4));g.setAttribute('bladeShape',new THREE.Float32BufferAttribute(along,4));
 g.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_,i)=>i%3===1?1:0),3));g.setIndex(index);
 g.boundingSphere=new THREE.Sphere(new THREE.Vector3(PATCH/2,1,PATCH/2),PATCH);return g;
}

export function makeWalkGrass(scene,world){
 const heights=new Float32Array(TEX*TEX),mask=new Uint8Array(TEX*TEX*4);
 const heightTex=new THREE.DataTexture(heights,TEX,TEX,THREE.RedFormat,THREE.FloatType);heightTex.minFilter=heightTex.magFilter=THREE.NearestFilter;heightTex.needsUpdate=true;
 const maskTex=new THREE.DataTexture(mask,TEX,TEX,THREE.RGBAFormat);maskTex.minFilter=maskTex.magFilter=THREE.LinearFilter;maskTex.colorSpace=THREE.NoColorSpace;maskTex.needsUpdate=true;
 const u={grassHeight:{value:heightTex},grassMask:{value:maskTex},grassOrigin:{value:new THREE.Vector3()},grassEye:{value:new THREE.Vector3()},...WIND};
 const mat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.9,side:THREE.FrontSide});mat.userData.thermalClass=THERMAL_CLASS.GRASS;
 mat.onBeforeCompile=shader=>{Object.assign(shader.uniforms,u);
  shader.vertexShader=`attribute vec4 bladeData;attribute vec4 bladeShape;uniform sampler2D grassHeight;uniform sampler2D grassMask;uniform vec3 grassOrigin;uniform vec3 grassEye;varying vec3 vGrass;varying float vGrassK;
${WIND_GLSL}
float gH(vec2 p){vec2 t=(p-grassOrigin.xz);vec2 i=floor(t),f=t-i;ivec2 a=ivec2(clamp(i,vec2(0.),vec2(${TEX-2}.)));
 float h00=texelFetch(grassHeight,a,0).r,h10=texelFetch(grassHeight,a+ivec2(1,0),0).r,h01=texelFetch(grassHeight,a+ivec2(0,1),0).r,h11=texelFetch(grassHeight,a+ivec2(1,1),0).r;
 return mix(mix(h00,h10,f.x),mix(h01,h11,f.x),f.y)+grassOrigin.y;}
`+shader.vertexShader.replace('#include <begin_vertex>',`
 vec2 wxz=instanceMatrix[3].xz+bladeData.xy;
 vec4 m=texture2D(grassMask,(wxz-grassOrigin.xz)/${TEX}.0);
 float dist=length(wxz-grassEye.xz),fade=1.0-smoothstep(16.0,26.0,dist);
 float h=bladeData.w*(.55+.9*m.a)*fade*step(bladeData.z,m.a*1.15);
 float k=bladeShape.x;
 vec2 dir=vec2(cos(bladeShape.z),sin(bladeShape.z)),side=vec2(-dir.y,dir.x);
 float width=(bladeShape.y==0.0?0.0:.022*(1.0-k*.6))*bladeShape.y;
 vec2 bend=windAt(wxz,k,bladeData.z*6.28)*.32+dir*k*k*h*.25;
 vec3 transformed=vec3(bladeData.x+side.x*width+bend.x,gH(wxz)+k*h,bladeData.y+side.y*width+bend.y);
 // instanceMatrix carries only the patch offset (x,z); remove its y so the ground height is absolute.
 transformed.y-=instanceMatrix[3].y;
 vGrass=m.rgb*.25*(.82+.36*bladeData.z);vGrassK=k;`)
   .replace('#include <beginnormal_vertex>','vec3 objectNormal=vec3(0.0,1.0,0.0);');
  shader.fragmentShader='varying vec3 vGrass;varying float vGrassK;\n'+shader.fragmentShader.replace('#include <color_fragment>',
   '#include <color_fragment>\n diffuseColor.rgb=vGrass*mix(.45,1.08,vGrassK);');
 };
 mat.customProgramCacheKey=()=>'walk-grass-v1';
 const geo=bladeGeometry(),mesh=new THREE.InstancedMesh(geo,mat,GRID*GRID);mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.castShadow=false;mesh.count=0;scene.add(mesh);
 const m4=new THREE.Matrix4(),villages=new Map();let ox=NaN,oz=NaN,seen=-1;
 const villageAt=(x,z)=>{const tx=Math.floor(x/world.tileSize),tz=Math.floor(z/world.tileSize),k=tx+','+tz;if(!villages.has(k))villages.set(k,villageForTile(world,tx,tz));return villages.get(k);};
 // Inside a building footprint, on a pavement or on a driveway of the village plan?
 function blocked(v,x,z){
  if(!v)return false;
  for(const h of v.homes){if(Math.abs(h.x-x)>35||Math.abs(h.z-z)>35)continue;const c=Math.cos(h.angle),s=Math.sin(h.angle),dx=x-h.x,dz=z-h.z,lx=dx*c-dz*s,lz=dx*s+dz*c;
   for(const [rx,rz,rw,rd] of h.rects||[[0,0,h.w,h.d]])if(Math.abs(lx-rx)<rw/2+.15&&Math.abs(lz-rz)<rd/2+.15)return true;}
  const dx=x-v.x,dz=z-v.z,uu=dx*v.co+dz*v.si,ww=-dx*v.si+dz*v.co-v.curve(uu);
  for(const p of v.pavements||[]){const row=v.rows[p.row],d=(ww-v.rowAt(row,uu))*p.side-row.width/2;if(uu>p.u0&&uu<p.u1&&d>p.d0-.3&&d<p.d1+.2)return true;}
  for(const lot of v.lots){if(lot.fence==null||Math.abs(lot.u-uu)>2.2)continue;const row=v.rows[lot.rowIndex],d=(ww-v.rowAt(row,uu))*lot.side-row.width/2;if(d>-.5&&d<lot.setback)return true;}
  return false;
 }
 function rebuild(cx,cz){
  ox=Math.floor(cx/8)*8-TEX/2;oz=Math.floor(cz/8)*8-TEX/2;const base=nearGroundHeight(world,cx,cz);
  // Street-life patches near this texture (paving keeps grass off; litter under trees thins it).
  const near=[];for(const list of GROUND_AREAS.values())for(let i=0;i<list.length;i+=6){const r=Math.max(list[i+2],list[i+3]);if(list[i]+r>ox&&list[i]-r<ox+TEX&&list[i+1]+r>oz&&list[i+1]-r<oz+TEX)near.push(...list.subarray(i,i+6));}
  const areas=new Float32Array(near);
  for(let j=0;j<TEX;j++)for(let i=0;i<TEX;i++){
   const x=ox+i,z=oz+j,o=j*TEX+i,y=nearGroundHeight(world,x,z);heights[o]=y-base;
   let dens=0,r=.085,g=.105,b=.045; // linear albedo (stored ×4 in the mask)
   if(contains(world,x,z)&&y>3){
    const forest=vegetation(world,x,z),v=villageAt(x,z),f=surfaceAt(world,x,z,fieldAt(world,x,z),y,forest,v);
    if(!(f.road>.12||f.court>.25||f.garden>.3||forest>.92||f.kind===2&&f.verge<.25&&f.yard<.3||blocked(v,x,z))){
     // Meadow and verges dense; yards trodden; dry stubble fields sparse and straw coloured; forest floor patchy.
     dens=f.yard>.65?.55:f.verge>.3?1:forest>.45?.45:f.kind===1?.38:f.kind===3||f.kind===5?.92:.8;
     const cover=areas.length?groundCover(x,z,areas):0;dens*=cover>=1?0:1-cover;
     const n=hash(Math.floor(x/6),Math.floor(z/6),world.seed+361),dry=f.kind===1?.8:Math.max(0,n-.55)*1.6;
     r=.085+.08*dry;g=.105+.035*dry;b=.045+.025*dry;dens*=.8+.4*hash(Math.floor(x/3),Math.floor(z/3),world.seed+362);
    }
   }
   mask[o*4]=Math.min(255,r*1020);mask[o*4+1]=Math.min(255,g*1020);mask[o*4+2]=Math.min(255,b*1020);mask[o*4+3]=Math.min(255,dens*255);
  }
  heightTex.needsUpdate=maskTex.needsUpdate=true;u.grassOrigin.value.set(ox,base,oz);
 }
 return {
  mesh,
  update(camera){
   const x=camera.position.x,z=camera.position.z;
   if(!(Math.abs(x-(ox+TEX/2))<8&&Math.abs(z-(oz+TEX/2))<8)||seen!==GROUND_AREAS_VERSION.value){seen=GROUND_AREAS_VERSION.value;rebuild(x,z);}
   u.grassEye.value.copy(camera.position);
   // Patches on the 8 m grid around the walker, within the dense radius.
   const px=Math.floor(x/PATCH),pz=Math.floor(z/PATCH),r=Math.floor(GRID/2);let n=0;
   for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){const gx=(px+i)*PATCH,gz=(pz+j)*PATCH,dx=Math.max(0,Math.abs(gx+PATCH/2-x)-PATCH/2),dz=Math.max(0,Math.abs(gz+PATCH/2-z)-PATCH/2);
    if(dx*dx+dz*dz>26*26)continue;if(gx<ox||gz<oz||gx+PATCH>ox+TEX||gz+PATCH>oz+TEX)continue;m4.makeTranslation(gx,0,gz);mesh.setMatrixAt(n++,m4);}
   mesh.count=n;mesh.instanceMatrix.needsUpdate=true;
  },
  dispose(){scene.remove(mesh);geo.dispose();mat.dispose();heightTex.dispose();maskTex.dispose();}
 };
}
