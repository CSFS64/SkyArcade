import * as THREE from '/vendor/three.module.js';
import {mergeGeometries} from '/vendor/addons/utils/BufferGeometryUtils.js';
import {FAMILIES,originalVariant,surfaceUV,materialRepeat,facadeAmbient,mappedTint} from './village-visual.mjs';
// A compact library of original architectural artwork: wall, gable/hip roof,
// glazed inset surrounds, sills and connected wings in shared material batches.
// kit: the Blender-built house library (scripts/blender/village-kit.py → village-kit.glb), already
// loaded and parsed. Without it (art inspector, tests, missing file) the procedural houses are used.
export const KIT_UV_SPAN=64;
export function makeOriginalVillageArt(surfaces,kit=null){
 const result=new Map(),materials=new Map();
 function mat(key,color){
  const id=key+':'+color;if(materials.has(id))return materials.get(id);
  const m=new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(...mappedTint(color,!!surfaces[key])),map:surfaces[key]||null,normalMap:surfaces[key+'Normal']||null,roughnessMap:surfaces[key+'Rough']||null,roughness:.88,vertexColors:true,metalness:key==='metalRoof'?.08:0,normalScale:new THREE.Vector2(.45,.45),envMapIntensity:.65});m.userData.repeat=materialRepeat(key);m.userData.thermalRole=key;
  materials.set(id,m);return m;
 }
 const glass=new THREE.MeshStandardMaterial({color:0x414c50,roughness:.23,vertexColors:true,metalness:0,envMapIntensity:.8});
 const door=new THREE.MeshStandardMaterial({color:0x665c4e,roughness:.9,vertexColors:true});
 const dark=new THREE.MeshStandardMaterial({color:0x514b43,roughness:1,vertexColors:true});
 glass.userData.thermalRole='glass';door.userData.thermalRole=dark.userData.thermalRole='wood';
 const keyFor=(f,i,c)=>'original-'+f+'-'+i+'-'+Number(c);
 // Blender kit: per-role materials share the procedural ones (same textures, paint and LWIR roles).
 // Geometry is dequantised to float, UVs unpacked from [0,1] to metres / texture repeat,
 // and the baked AO in the vertex colour is multiplied by the variant's facade/roof tone.
 const logEnd=new THREE.MeshStandardMaterial({color:0xc4ab88,roughness:.95,vertexColors:true});logEnd.userData.thermalRole='wood';
 const frame=new THREE.MeshStandardMaterial({color:0xe2e0d8,roughness:.7,vertexColors:true});frame.userData.thermalRole='wood';
 // Natural (unpainted) logs: the plank photo is dark brown; weathered pine logs are a warm grey-honey.
 let logs=null;
 function logMat(){
  if(logs)return logs;
  logs=new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(...(surfaces.wood?[1.85,1.55,1.22]:[.42,.33,.24])),map:surfaces.wood||null,normalMap:surfaces.woodNormal||null,roughnessMap:surfaces.woodRough||null,roughness:.9,vertexColors:true,normalScale:new THREE.Vector2(.6,.6),envMapIntensity:.6});
  logs.userData.repeat=materialRepeat('wood');logs.userData.thermalRole='wood';logs.userData.noPaint=true;return logs;
 }
 function kitAsset(spec){
  const name='kit-'+spec.family+'-'+spec.index+'-'+Number(spec.compound),root=kit?.getObjectByName(name);if(!root)return null;
  const info=typeof root.userData.kit==='string'?JSON.parse(root.userData.kit):root.userData.kit,f=FAMILIES[spec.family];
  const roofMat=mat(f.roof,f.roofColor),eave=mat('wood',0x8a7b6c),logs=logMat();
  const roles={wall:mat(f.wall,f.color),log:logs,roof:roofMat,ridge:roofMat,base:mat('foundation',0xa9a398),sill:mat('',0x9aa0a2),trim:mat('',f.trim),frame,glass,dark,door,
   shutter:mat('',0x5f7f96),fascia:eave,soffit:eave,boards:eave,chimney:mat('brick',0xaaa096),metal:mat('',0x8d9295),roofsheet:mat('metalRoof',0xaaa9a2),logend:logEnd};
  const tone={wall:spec.facadeTone,log:spec.facadeTone,roof:spec.roofTone,ridge:spec.roofTone};
  const v=new THREE.Vector3(),nm=new THREE.Matrix3();
  function collect(obj){
   const out=new Map();
   obj.traverse(o=>{
    if(!o.isMesh)return;
    const role=String(o.material?.name||'').replace(/\.\d+$/,''),m=roles[role];if(!m)throw Error('Unknown kit material '+role+' in '+name);
    const src=o.geometry.attributes,n=src.position.count,p=new Float32Array(n*3),nn=new Float32Array(n*3),uv=new Float32Array(n*2),c=new Float32Array(n*3),rep=m.userData.repeat||[2,2],t=tone[role]??1;
    nm.getNormalMatrix(o.matrixWorld);
    for(let i=0;i<n;i++){
     v.fromBufferAttribute(src.position,i).applyMatrix4(o.matrixWorld);p[i*3]=v.x;p[i*3+1]=v.y;p[i*3+2]=v.z;
     v.fromBufferAttribute(src.normal,i).applyMatrix3(nm).normalize();nn[i*3]=v.x;nn[i*3+1]=v.y;nn[i*3+2]=v.z;
     uv[i*2]=(src.uv.getX(i)-.5)*KIT_UV_SPAN/rep[0];uv[i*2+1]=(src.uv.getY(i)-.5)*KIT_UV_SPAN/rep[1];
     const a=src.color?src.color.getX(i)*t:t;c[i*3]=c[i*3+1]=c[i*3+2]=a;
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));g.setAttribute('normal',new THREE.BufferAttribute(nn,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setAttribute('color',new THREE.BufferAttribute(c,3));
    if(o.geometry.index)g.setIndex(new THREE.BufferAttribute(Uint32Array.from(o.geometry.index.array),1));
    (out.get(m)||out.set(m,[]).get(m)).push(g);
   });
   return out;
  }
  const near=root.getObjectByName(name+'-near'),far=root.getObjectByName(name+'-far');if(!near||!far)return null;
  const merge=source=>{const out=[];for(const [material,list] of source){const geometry=mergeGeometries(list,false);for(const g of list)g.dispose();if(!geometry)throw Error('Kit merge failed '+name);out.push({geometry,material,matrix:new THREE.Matrix4()});}return out;};
  const parts=merge(collect(near)),lodParts=merge(collect(far));
  const bounds=new THREE.Box3();for(const p of parts){p.geometry.computeBoundingBox();bounds.union(p.geometry.boundingBox);}
  const size=bounds.getSize(new THREE.Vector3()),mid=bounds.getCenter(new THREE.Vector3());
  for(const p of [...parts,...lodParts])p.geometry.translate(-mid.x,-bounds.min.y,-mid.z);
  const fr=info.front;
  return {id:keyFor(spec.family,spec.index,spec.compound),kit:true,parts,lodParts,size,scale:1,yaw:0,
   anchors:{front:{x0:fr.x0-mid.x,x1:fr.x1-mid.x,z:fr.z-mid.z,eave:fr.eave-bounds.min.y}},baseRects:info.baseRects.map(r=>({x:r.x-mid.x,z:r.z-mid.z,w:r.w,d:r.d}))};
 }
 function build(spec){
  const f=FAMILIES[spec.family],w=spec.compound?24:11,d=spec.compound?19:8,h=spec.compound?6:5.3;
  const groups=new Map(),farGroups=new Map(),baseRects=[];let front=null;
  const fromKit=kitAsset(spec);if(fromKit)return fromKit;
  const wall=mat(f.wall,f.color),roof=mat(f.roof,f.roofColor),trim=mat('',f.trim),base=mat('foundation',0xa9a398),eave=mat('wood',0x8a7b6c);
  function add(g,m,detail=false,shadeHeight=0){const a=groups.get(m)||[],geometry=g.index?g.toNonIndexed():g;if(g.index)g.dispose();const pos=geometry.attributes.position,colors=new Float32Array(pos.count*3);for(let i=0;i<pos.count;i++){const tone=m===wall?spec.facadeTone:m===roof?spec.roofTone:1,c=tone*(shadeHeight?facadeAmbient(pos.getY(i)-.2,shadeHeight):1);colors.set([c,c,c],i*3);}geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));a.push(geometry);groups.set(m,a);if(!detail){const b=farGroups.get(m)||[];b.push(geometry);farGroups.set(m,b);}}
  function box(m,x,y,z,ww,hh,dd,rot=0,detail=false,shadeHeight=0){
   const g=new THREE.BoxGeometry(ww,hh,dd,1,shadeHeight?Math.max(2,Math.ceil(hh/.35)):1,1),uv=g.attributes.uv;
   const norms=g.attributes.normal;for(let j=0;j<uv.count;j++){const dims=Math.abs(norms.getX(j))>.5?[dd,hh]:Math.abs(norms.getY(j))>.5?[ww,dd]:[ww,hh];uv.setXY(j,uv.getX(j)*dims[0]/(m.userData.repeat?.[0]||2),uv.getY(j)*dims[1]/(m.userData.repeat?.[1]||2));}
   g.rotateY(rot);g.translate(x,y,z);add(g,m,detail,shadeHeight);
  }
  function polygon(m,pts,axisHint=null){
   const a=[],u=[],o=new THREE.Vector3(...pts[0]),edge=new THREE.Vector3(...pts[1]).sub(o),normal=new THREE.Vector3(...pts[2]).sub(o).cross(edge).negate().normalize();
   const axis=axisHint?new THREE.Vector3(...axisHint):edge.clone();
   axis.addScaledVector(normal,-axis.dot(normal)).normalize();
   const v=new THREE.Vector3().crossVectors(normal,axis),repeat=m.userData.repeat||[2,2];
   for(let i=1;i<pts.length-1;i++){
    const cross=new THREE.Vector3(...pts[i]).sub(o).cross(new THREE.Vector3(...pts[i+1]).sub(o));
    if(cross.lengthSq()<1e-12)continue;
    for(const p of [pts[0],pts[i],pts[i+1]]){a.push(...p);u.push(...surfaceUV(p,pts[0],axis.toArray(),v.toArray(),...repeat));}
   }
   if(!a.length)return;
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(a,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));g.computeVertexNormals();add(g,m);
  }
  function fascia(a,b,m){
   const down=p=>[p[0],p[1]-spec.eaveDepth,p[2]];
   polygon(m,[a,down(a),down(b),b]);
  }
  function house(x,z,ww,dd,hh,rr,hip,windows,main){
   const y=spec.plinth??.20,top=y+hh,peak=top+rr,e=spec.overhang;
   baseRects.push({x,z,w:ww*.99,d:dd*.99});
   if(main)front={x0:x-ww/2,x1:x+ww/2,z:z-dd/2,eave:top};
   box(base,x,y/2,z,ww+.06,y,dd+.06);box(wall,x,y+hh/2,z,ww,hh,dd,0,false,hh);
   const l=x-ww/2-e,r=x+ww/2+e,a=z-dd/2-e,b=z+dd/2+e,sh=hip?Math.min(dd*.35,ww*.25):0;
   const L=[l,top,a],R=[r,top,a],B=[r,top,b],A=[l,top,b],P=[l+sh,peak,z],Q=[r-sh,peak,z];
   polygon(roof,[L,P,Q,R],[1,0,0]);polygon(roof,[A,B,Q,P],[1,0,0]);
   // Close eaves and overhangs. A solid soffit avoids seeing through one-sided roofs.
   polygon(eave,[L,R,B,A]);fascia(R,L,eave);fascia(A,B,eave);
   if(hip){polygon(roof,[L,A,P],[0,0,1]);polygon(roof,[R,Q,B],[0,0,1]);fascia(L,A,eave);fascia(B,R,eave);}
   else{
    // Gables: often boarded in painted planks with a small attic window.
    const gm=spec.boards?eave:wall;
    polygon(gm,[[x-ww/2,top,z-dd/2],[x-ww/2,top,z+dd/2],[x-ww/2,peak,z]],[0,0,1]);polygon(gm,[[x+ww/2,top,z+dd/2],[x+ww/2,top,z-dd/2],[x+ww/2,peak,z]],[0,0,1]);fascia(L,P,eave);fascia(P,A,eave);fascia(B,Q,eave);fascia(Q,R,eave);
    if(main)for(const s of [-1,1]){box(dark,x+s*(ww/2+.02),top+rr*.32,z,.05,Math.min(.6,rr*.38),.5,0,true);box(trim,x+s*(ww/2+.04),top+rr*.32,z,.04,Math.min(.72,rr*.46),.62,0,true);}
   }
   // Gutters along the long eaves and downpipes at the corners.
   if(main&&spec.gutters){const gm=mat('',0x8d9295);for(const s of [-1,1]){box(gm,x,top-spec.eaveDepth-.06,z+s*(dd/2+e-.06),ww+2*e,.1,.12,0,true);for(const sx of [-1,1])box(gm,x+sx*(ww/2+e-.12),(top-spec.eaveDepth)/2,z+s*(dd/2+.08),.08,top-spec.eaveDepth,.08,0,true);}}
   // TV aerial on the ridge.
   if(main&&spec.aerial){const am=mat('',0x56595c),ax=x-ww*.22;box(am,ax,peak+.9,z,.035,1.9,.035,0,true);for(const k of [0,1,2])box(am,ax,peak+1.2+k*.28,z,.03,.03,1.1-.25*k,0,true);}
   for(const side of [-1,1]){
    const zz=z+side*(dd/2+.018);
    for(let i=0;i<windows;i++){
     const xx=x-ww/2+ww*(i+1)/(windows+1),yy=y+hh*.57,wh=Math.min(1.08,hh*.40),wwin=Math.min(1.05,ww/(windows+1)*.58);
     if(main&&side===1&&Math.abs(xx-x)<.65)continue;
     box(dark,xx,yy,zz,wwin+.14,wh+.14,.07,0,true);box(trim,xx,yy,zz+side*.04,wwin+.07,wh+.07,.055);box(glass,xx,yy,zz+side*.075,wwin-.08,wh-.08,.035);
     box(trim,xx,yy,zz+side*.10,.055,wh,.05,0,true);box(trim,xx,yy,zz+side*.10,wwin,.045,.05,0,true);box(trim,xx,yy-wh/2-.07,zz+side*.095,wwin+.21,.09,.15,0,true);
     // Window surround (наличник): side boards and a crown above.
     if(main){for(const s of [-1,1])box(trim,xx+s*(wwin/2+.1),yy,zz+side*.05,.11,wh+.22,.06,0,true);box(trim,xx,yy+wh/2+.17,zz+side*.06,wwin+.42,.16,.09,0,true);box(trim,xx,yy+wh/2+.3,zz+side*.06,wwin+.2,.1,.07,0,true);}
     if(main&&spec.shutters){for(const s of [-1,1])box(eave,xx+s*(wwin*.76),yy,zz+side*.045,wwin*.45,wh+.05,.07);}
    }
   }
   if(main&&spec.veranda){
    // Glazed veranda on the yard side: low wall, a band of windows, a lean-to roof; the door moves to its front.
    const vw=Math.min(ww*.48,4.2),vd=2.1,vh=hh*.86,vx=x+ww*.18,vz=z+dd/2+vd/2,vt=y+vh;
    box(base,vx,y/2,vz,vw+.06,y,vd+.06);box(wall,vx,y+.45,vz,vw,.9,vd,0,false,.9);
    box(glass,vx,y+.9+(vh-.9)/2,vz,vw-.1,vh-.95,vd-.1);
    for(let k=0;k<=4;k++){const px=vx-vw/2+vw*k/4;box(trim,px,y+.9+(vh-.9)/2,vz+vd/2,.08,vh-.9,.08,0,true);}
    for(const s of [-1,1])box(trim,vx+s*(vw/2),y+.9+(vh-.9)/2,vz,.08,vh-.9,vd,0,true);
    box(trim,vx,vt-.04,vz,vw+.04,.1,vd+.04);
    const rl=vx-vw/2-.2,rr2=vx+vw/2+.2;polygon(roof,[[rl,vt+.02,vz+vd/2+.3],[rr2,vt+.02,vz+vd/2+.3],[rr2,Math.min(top-.1,vt+.75),z+dd/2],[rl,Math.min(top-.1,vt+.75),z+dd/2]],[1,0,0]);
    box(dark,vx-vw*.25,y+.95,vz+vd/2+.02,.95,1.95,.06);box(door,vx-vw*.25,y+.95,vz+vd/2+.06,.82,1.85,.05);box(base,vx-vw*.25,y/2,vz+vd/2+.35,1.3,y,.7);
    if(y>.3)box(base,vx-vw*.25,y/4,vz+vd/2+.92,1.1,y/2,.45);baseRects.push({x:vx,z:vz,w:vw,d:vd},{x:vx-vw*.25,z:vz+vd/2+.35,w:1.3,d:.7});
   }else if(main){box(dark,x,y+hh*.34,z+dd/2+.02,1.08,hh*.68,.08);box(door,x,y+hh*.34,z+dd/2+.075,.87,hh*.64,.06);box(base,x,y/2,z+dd/2+.32,1.55,y,.66);if(y>.3)box(base,x,y/4,z+dd/2+.87,1.3,y/2,.45);baseRects.push({x,z:z+dd/2+.32,w:1.55,d:.66});
    // Door canopy on two brackets.
    box(eave,x,y+hh*.72,z+dd/2+.42,1.7,.07,.9,0,true);for(const s of [-1,1])box(trim,x+s*.75,y+hh*.62,z+dd/2+.35,.06,.22,.7,0,true);}
   if(main&&spec.chimney){const cm=mat('brick',0xaaa096),xx=x+ww*.24;box(cm,xx,peak-.18,z-.30,.54,1.03,.55);box(base,xx,peak+.36,z-.30,.68,.12,.69);}
  }
  const mh=h*spec.wallH,rh=h*spec.roofH;
  if(spec.wing){
   const mainW=w*(spec.compound?.62:.72),mainD=d*(spec.compound?.50:.77),mx=-(w-mainW)/2+.2,mz=-(d-mainD)/2+.25;
   house(mx,mz,mainW,mainD,mh,rh,spec.hip,spec.windows,true);
   const wingW=w-mainW-.15,wingD=d*spec.wingRatio;
   house(w/2-wingW/2-.2,d/2-wingD/2-.25,wingW,wingD,mh*.68,rh*.58,false,1,false);
  }else house(0,0,w-.6,d-.5,mh,rh,spec.hip,spec.windows,true);
  function mergeParts(source){const out=[];for(const [material,list] of source){const geometry=mergeGeometries(list,false);if(!geometry)throw Error('Original art merge failed');out.push({geometry,material,matrix:new THREE.Matrix4()});}return out;}
  const parts=mergeParts(groups),lodParts=mergeParts(farGroups);
  for(const list of groups.values())for(const g of list)g.dispose();
  const bounds=new THREE.Box3();for(const p of parts){p.geometry.computeBoundingBox();bounds.union(p.geometry.boundingBox);}
  const size=bounds.getSize(new THREE.Vector3()),mid=bounds.getCenter(new THREE.Vector3());
  for(const p of [...parts,...lodParts])p.geometry.translate(-mid.x,-bounds.min.y,-mid.z);
  return {id:keyFor(spec.family,spec.index,spec.compound),parts,lodParts,size,scale:1,yaw:0,anchors:{front:{x0:front.x0-mid.x,x1:front.x1-mid.x,z:front.z-mid.z,eave:front.eave-bounds.min.y}},baseRects:baseRects.map(r=>({...r,x:r.x-mid.x,z:r.z-mid.z}))};
 }
 for(let f=0;f<FAMILIES.length;f++)for(let i=0;i<6;i++)for(const c of [false,true]){const a=build(originalVariant(f,i,c));result.set(a.id,a);}
 return {assets:result,get(spec){return result.get(keyFor(spec.family,spec.index,spec.compound));}};
}
