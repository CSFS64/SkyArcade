import {turfUniforms,writeTurfSample} from './summer-surfaces.mjs';
import {SCENE_PROFILE} from './village-visual.mjs';
import * as THREE from '/vendor/three.module.js';
import {nearGroundHeight,surfaceAt,fieldAt,villageForTile,hash,noise} from './countryside-layout.mjs';
import {GROUND_AREAS,GROUND_AREAS_VERSION,groundCover} from './ground-areas.mjs';
import {vegetation,contains} from './world-pack.mjs';
import {WIND,WIND_GLSL} from './wind.mjs';
import {THERMAL_CLASS} from './thermal.mjs';
// First person: a dense field of real grass blades around the walker (~26 m), bending in the shared wind.
// Blades are instanced in 8 m patches; a height texture (exact ground, 1 m) and a mask texture (live grass, dry fraction,
// exposed soil and valid ground for meadow, verge, yard; nothing on roads, courts, beds, pavements, driveways or inside
// buildings) are rebuilt around the walker every few metres. Beyond it the regular grass clumps continue.

const PATCH=8,BLADES=4352,GRID=9,TEX=80; // 8 m patches, ~68 blades/m², 9×9 patches, 80 m textures at 1 m

function bladeGeometry(){
 // Five vertices per blade (root pair, mid pair, tip), three triangles; both sides drawn by the material.
 const pos=[],data=[],along=[],index=[];
 for(let b=0;b<BLADES;b++){
  // Fans of leaves share a root and moisture, not a height or an angle.
  const root=Math.floor(b/3),leaf=b%3;
  const x=hash(root,7,91)*PATCH+.066*hash(b,11,102),z=hash(root,11,93)*PATCH+.066*hash(b,7,104),rnd=hash(root,17,94);
  const h=(.13+.24*hash(root,19,95)**1.6)*(.65+.55*hash(b,53,97));
  const yaw=hash(root,23,96)*Math.PI*2+leaf*2.13+hash(b,47,98)*.64;
  const k=pos.length/3;
  for(const [v,side] of [[0,-1],[0,1],[.55,-1],[.55,1],[1,0]]){pos.push(0,0,0);data.push(x,z,rnd,h);along.push(v,side,yaw,0);}
  // Render both sides with one set of indices. Correct backface normals below.
  index.push(k,k+1,k+3,k,k+3,k+2,k+2,k+3,k+4);
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('bladeData',new THREE.Float32BufferAttribute(data,4));g.setAttribute('bladeShape',new THREE.Float32BufferAttribute(along,4));
 g.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_,i)=>i%3===1?1:0),3));g.setIndex(index);
 g.boundingSphere=new THREE.Sphere(new THREE.Vector3(PATCH/2,1,PATCH/2),PATCH);return g;
}

// One instanced mesh for clover leaves, daisies and the occasional cornflower.
// Each patch takes the same height and exclusion samples as the grass.
function herbGeometry(){
 const vertices=[],roots=[],colors=[],indices=[];
 const color=new THREE.Color();
 function face(root,hex,...pts){
  const n=vertices.length/3;color.setHex(hex);
  for(const p of pts){vertices.push(...p);roots.push(...root);colors.push(color.r,color.g,color.b);}
  for(let j=2;j<pts.length;j++)indices.push(n,n+j-1,n+j,n,n+j,n+j-1);
 }
 for(let i=0;i<42;i++){
  const x=hash(i,83,22)*PATCH,z=hash(i,84,23)*PATCH,phase=hash(i,85,24),a=phase*6.283;
  const root=[x,z,phase],h=.105+.115*hash(i,86,25);
  for(let j=0;j<3;j++){
   const t=a+j*2.094,c=Math.cos(t),s=Math.sin(t);
   const p=(r,w,v)=>[r*c-w*s,h+v,r*s+w*c];
   face(root,j===2?0x727d3e:0x596c37,p(0,0,0),p(.034,-.023,.009),p(.061,0,.017),p(.034,.023,.009));
  }
  const flower=i%4===0,top=flower?h+.135:h;
  face(root,0x68753b,[-.004,0,0],[.004,0,0],[.003,top,0],[-.003,top,0]);
  face(root,0x68753b,[0,0,-.004],[0,0,.004],[0,top,.003],[0,top,-.003]);
  if(!flower)continue;
  for(let j=0;j<7;j++){
   const t=a+j*6.283/7,c=Math.cos(t),s=Math.sin(t);
   face(root,i%12===0?0x8898c3:0xece6ce,[0,top,0],[.034*c-.009*s,top+.01,.034*s+.009*c],[.034*c+.009*s,top+.01,.034*s-.009*c]);
  }
  face(root,0xdca840,[-.012,top+.005,0],[0,top+.005,.012],[.012,top+.005,0],[0,top+.005,-.012]);
 }
 const g=new THREE.BufferGeometry();
 for(const [name,data] of [['position',vertices],['herbRoot',roots],['color',colors],['normal',vertices.map((_,i)=>i%3===1?1:0)]])
  g.setAttribute(name,new THREE.Float32BufferAttribute(data,3));
 g.setIndex(indices);return g;
}

export function makeWalkGrass(scene,world){
 const heights=new Float32Array(TEX*TEX),mask=new Uint8Array(TEX*TEX*4);
 const heightTex=new THREE.DataTexture(heights,TEX,TEX,THREE.RedFormat,THREE.FloatType);heightTex.minFilter=heightTex.magFilter=THREE.NearestFilter;heightTex.needsUpdate=true;
 const maskTex=new THREE.DataTexture(mask,TEX,TEX,THREE.RGBAFormat);maskTex.minFilter=maskTex.magFilter=THREE.LinearFilter;maskTex.colorSpace=THREE.NoColorSpace;maskTex.needsUpdate=true;
 const {turfMask,turfWindow}=turfUniforms(scene);
 turfMask.value=maskTex;
 const u={summerRange:SCENE_PROFILE.range,grassHeight:{value:heightTex},grassMask:{value:maskTex},grassOrigin:{value:new THREE.Vector3()},grassEye:{value:new THREE.Vector3()},...WIND};
 const mat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.9,side:THREE.DoubleSide});mat.userData.thermalClass=THERMAL_CLASS.GRASS;
 const grassSampling=`uniform float summerRange;uniform sampler2D grassHeight;uniform sampler2D grassMask;uniform vec3 grassOrigin;uniform vec3 grassEye;${WIND_GLSL}
float gH(vec2 p){vec2 t=(p-grassOrigin.xz);vec2 i=floor(t),f=t-i;ivec2 a=ivec2(clamp(i,vec2(0.),vec2(${TEX-2}.)));
 float h00=texelFetch(grassHeight,a,0).r,h10=texelFetch(grassHeight,a+ivec2(1,0),0).r,h01=texelFetch(grassHeight,a+ivec2(0,1),0).r,h11=texelFetch(grassHeight,a+ivec2(1,1),0).r;
 return mix(mix(h00,h10,f.x),mix(h01,h11,f.x),f.y)+grassOrigin.y;}
`;
 mat.onBeforeCompile=shader=>{Object.assign(shader.uniforms,u);
  shader.vertexShader=`attribute vec4 bladeData;attribute vec4 bladeShape;varying vec3 vGrass;varying float vGrassK;`+grassSampling+shader.vertexShader.replace('#include <begin_vertex>',`
 vec2 id=instanceMatrix[3].xz/8.;
 vec2 local=mod(bladeData.xy+fract(id*vec2(.617,.387)+id.yx*.271)*8.,8.);
 vec2 wxz=instanceMatrix[3].xz+local;
 vec4 m=texture2D(grassMask,(wxz-grassOrigin.xz+.5)/${TEX}.0);
 float dist=length(wxz-grassEye.xz),fade=1.0-smoothstep(16.0,26.0,dist/summerRange);
 float alive=fade*step(bladeData.z,m.a*1.1)*smoothstep(.13,.37,m.a);
 float h=bladeData.w*(.42+.8*m.a)*alive;
 float k=bladeShape.x;
 vec2 dir=vec2(cos(bladeShape.z),sin(bladeShape.z)),side=vec2(-dir.y,dir.x);
 float width=alive*(bladeShape.y==0.0?0.0:(.007+.006*bladeData.z)*(1.0-k*.57))*bladeShape.y;
 vec2 bend=windAt(wxz,k,bladeData.z*6.28)*.08*alive+dir*(.04+k*k*(.36+.55*fract(bladeData.z*9.)))*h;
 vec3 transformed=vec3(local.x+side.x*width+bend.x,gH(wxz)+k*h,local.y+side.y*width+bend.y);
 // instanceMatrix carries only the patch offset (x,z); remove its y so the ground height is absolute.
 transformed.y-=instanceMatrix[3].y;
 float dry=clamp(m.r+.17*m.g+(bladeData.z-.5)*.2,0.,1.);
 vGrass=mix(vec3(.082,.127,.036),vec3(.19,.155,.060),dry)*(.86+.31*fract(bladeData.z*21.4));vGrassK=k;`)
   .replace('#include <beginnormal_vertex>','vec3 objectNormal=vec3(0.0,1.0,0.0);');
  shader.fragmentShader='varying vec3 vGrass;varying float vGrassK;\n'+shader.fragmentShader.replace('#include <color_fragment>',
   '#include <color_fragment>\n diffuseColor.rgb=vGrass*mix(.58,1.36,vGrassK);')
   .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal*=faceDirection;');
 };
 mat.customProgramCacheKey=()=>'walk-grass-v3';
 const geo=bladeGeometry(),mesh=new THREE.InstancedMesh(geo,mat,GRID*GRID);mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.castShadow=false;mesh.count=0;scene.add(mesh);
 const herbMat=new THREE.MeshStandardMaterial({roughness:.91,vertexColors:true});
 herbMat.userData.thermalClass=THERMAL_CLASS.GRASS;
 herbMat.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,u);
  shader.vertexShader='attribute vec3 herbRoot;\n'+grassSampling+shader.vertexShader.replace('#include <begin_vertex>',`
   vec2 root=mod(herbRoot.xy+fract(instanceMatrix[3].zx*.073)*8.,8.);
   vec2 wxz=instanceMatrix[3].xz+root;
   vec4 m=texture2D(grassMask,(wxz-grassOrigin.xz+.5)/${TEX}.0);
   float fade=1.-smoothstep(9.,16.,length(wxz-grassEye.xz)/summerRange);
   float size=fade*smoothstep(.38,.72,m.a)*(1.-smoothstep(.29,.67,m.r));
   size*=smoothstep(.18,.52,.48+.26*sin(wxz.x*.85+wxz.y*.43)+.2*sin(wxz.y*1.13)+.16*herbRoot.z);
   vec2 o=windAt(wxz,position.y/.4,herbRoot.z*6.28)*.086;
   vec3 transformed=vec3(root.x,gH(wxz),root.y)+(position+vec3(o.x,0.,o.y))*size;
  `);
 };
 herbMat.customProgramCacheKey=()=>'summer-herbs-v1';
 const herbs=new THREE.InstancedMesh(herbGeometry(),herbMat,GRID*GRID);
 herbs.frustumCulled=false;herbs.count=0;herbs.receiveShadow=true;scene.add(herbs);
 const frustum=new THREE.Frustum(),vp=new THREE.Matrix4(),sphere=new THREE.Sphere(new THREE.Vector3(),8);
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
 // Retain the overlapping samples when moving by one 8 m cell. A streamed
 // layout change or a teleport always invalidates the affected mask.
 const priorMask=new Uint8Array(mask.length);
 function rebuild(cx,cz){
  const oldX=ox,oldZ=oz,reuse=seen===GROUND_AREAS_VERSION.value;
  if(reuse)priorMask.set(mask);
  seen=GROUND_AREAS_VERSION.value;
  ox=Math.round(cx/8)*8-TEX/2;oz=Math.round(cz/8)*8-TEX/2;villages.clear();const base=nearGroundHeight(world,cx,cz);
  // Street-life patches near this texture (paving keeps grass off; litter under trees thins it).
  const near=[];for(const list of GROUND_AREAS.values())for(let i=0;i<list.length;i+=6){const r=Math.max(list[i+2],list[i+3]);if(list[i]+r>ox&&list[i]-r<ox+TEX&&list[i+1]+r>oz&&list[i+1]-r<oz+TEX)near.push(...list.subarray(i,i+6));}
  const areas=new Float32Array(near);
  for(let j=0;j<TEX;j++)for(let i=0;i<TEX;i++){
   const x=ox+i,z=oz+j,o=j*TEX+i,y=nearGroundHeight(world,x,z);heights[o]=y-base;
   const ix=x-oldX,iz=z-oldZ;
   if(reuse&&ix>=0&&ix<TEX&&iz>=0&&iz<TEX){
    const src=(iz*TEX+ix)*4;
    for(let c=0;c<4;c++)mask[o*4+c]=priorMask[src+c];
    continue;
   }
   mask.fill(0,o*4,o*4+4);
   const override=world.tiles?.[Math.floor(x/world.tileSize)+','+Math.floor(z/world.tileSize)];
   if(!override?.albedo&&!override?.vegetation&&contains(world,x,z)&&y>3){
    const forest=vegetation(world,x,z),v=villageAt(x,z),f=surfaceAt(world,x,z,fieldAt(world,x,z),y,forest,v);
    if(!(f.road>.12||f.court>.25||f.garden>.3||forest>.92||f.kind===2&&f.verge<.25&&f.yard<.3||blocked(v,x,z))){
     // Meadow and verges dense; yards trodden; dry stubble fields sparse and straw coloured; forest floor patchy.
     const dens=f.yard>.65?.86:f.verge>.3?1:forest>.45?.45:f.kind===1?.38:f.kind===3||f.kind===5?.92:.8;
     const cover=areas.length?groundCover(x,z,areas):0;
     const n=noise(x/12,z/12,world.seed+361)*.65+noise(x/3,z/3,world.seed+363)*.35;
     // An underlying harvested field must not turn an entire yard to stubble.
     const dry=f.kind===1&&f.yard<.25&&f.verge<.25?.84:Math.min(1,Math.max(0,n-.44)*2.5);
     const clump=noise(x/2.8,z/2.8,world.seed+362);
     writeTurfSample(mask,o*4,dens,dry,clump,cover);
    }
   }
  }
  turfWindow.value.set([ox,oz,1/TEX]);
  heightTex.needsUpdate=maskTex.needsUpdate=true;u.grassOrigin.value.set(ox,base,oz);
 }
 return {
  mesh,
  update(camera){
   const x=camera.position.x,z=camera.position.z;
   if(!(Math.abs(x-(ox+TEX/2))<8&&Math.abs(z-(oz+TEX/2))<8)||seen!==GROUND_AREAS_VERSION.value){rebuild(x,z);}
   u.grassEye.value.copy(camera.position);
   // Reject whole patches before vertex work. Include their vertical extent
   // and an extra metre for wind, slopes and temporal camera jitter.
   const quality=u.summerRange.value,limit=26*quality;
   geo.setDrawRange(0,9*Math.floor(BLADES*quality));
   camera.updateMatrixWorld();
   frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
   const px=Math.floor(x/PATCH),pz=Math.floor(z/PATCH),r=Math.floor(GRID/2);
   let n=0,flowers=0;
   for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
    const gx=(px+i)*PATCH,gz=(pz+j)*PATCH;
    const dx=Math.max(0,Math.abs(gx+4-x)-4),dz=Math.max(0,Math.abs(gz+4-z)-4);
    const distance=dx*dx+dz*dz;
    if(distance>limit*limit||gx<ox||gz<oz||gx+PATCH>ox+TEX-1||gz+PATCH>oz+TEX-1)continue;
    sphere.center.set(gx+4,heights[(gz+4-oz)*TEX+gx+4-ox]+u.grassOrigin.value.y+.4,gz+4);
    if(!frustum.intersectsSphere(sphere))continue;
    m4.makeTranslation(gx,0,gz);mesh.setMatrixAt(n++,m4);
    if(distance<(16*quality)**2)herbs.setMatrixAt(flowers++,m4);
   }
   herbs.count=flowers;herbs.instanceMatrix.needsUpdate=true;
   mesh.count=n;mesh.instanceMatrix.needsUpdate=true;
  },
  dispose(){
   if(turfMask.value===maskTex){turfMask.value=null;turfWindow.value.fill(0);}
   scene.remove(mesh,herbs);herbs.dispose();herbs.geometry.dispose();herbMat.dispose();
   mesh.dispose();geo.dispose();mat.dispose();heightTex.dispose();maskTex.dispose();
  }
 };
}
