import * as THREE from '/vendor/three.module.js';
import {mergeGeometries} from '/vendor/addons/utils/BufferGeometryUtils.js';
import {FAMILIES,originalVariant} from './village-visual.mjs';
// A compact library of original architectural artwork: wall, gable/hip roof,
// glazed inset surrounds, sills and connected wings in shared material batches.
export function makeOriginalVillageArt(surfaces){
 const result=new Map(),materials=new Map();
 function mat(key,color){
  const id=key+':'+color;if(materials.has(id))return materials.get(id);
  const m=new THREE.MeshStandardMaterial({color,map:surfaces[key]||null,normalMap:surfaces[key+'Normal']||null,roughnessMap:surfaces[key+'Rough']||null,roughness:.93,metalness:key==='metalRoof'?.18:0});
  materials.set(id,m);return m;
 }
 const glass=new THREE.MeshStandardMaterial({color:0x454c48,roughness:.32,metalness:.12});
 const door=new THREE.MeshStandardMaterial({color:0x665c4e,roughness:.9});
 const dark=new THREE.MeshStandardMaterial({color:0x514b43,roughness:1});
 const keyFor=(f,i,c)=>'original-'+f+'-'+i+'-'+Number(c);
 function build(spec){
  const f=FAMILIES[spec.family],w=spec.compound?24:11,d=spec.compound?19:8,h=spec.compound?6:5.3;
  const groups=new Map();
  const wall=mat(f.wall,f.color),roof=mat(f.roof,f.roofColor),trim=mat('',f.trim),base=mat('foundation',0xa9a398);
  function add(g,m){const a=groups.get(m)||[];a.push(g.index?g.toNonIndexed():g);if(g.index)g.dispose();groups.set(m,a);}
  function box(m,x,y,z,ww,hh,dd,rot=0){
   const g=new THREE.BoxGeometry(ww,hh,dd),uv=g.attributes.uv;
   for(let face=0;face<6;face++){const dims=face<2?[dd,hh]:face<4?[ww,dd]:[ww,hh];for(let j=face*4;j<face*4+4;j++)uv.setXY(j,uv.getX(j)*dims[0]/2,uv.getY(j)*dims[1]/2);}
   g.rotateY(rot);g.translate(x,y,z);add(g,m);
  }
  function polygon(m,pts){
   const a=[],u=[];const o=new THREE.Vector3(...pts[0]),axis=new THREE.Vector3(...pts[1]).sub(o).normalize(),normal=new THREE.Vector3(...pts[2]).sub(o).cross(axis).normalize(),v=new THREE.Vector3().crossVectors(normal,axis);
   for(let i=1;i<pts.length-1;i++)for(const p of [pts[0],pts[i],pts[i+1]]){a.push(...p);const q=new THREE.Vector3(...p).sub(o);u.push(q.dot(axis)/2,q.dot(v)/2);}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(a,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));g.computeVertexNormals();add(g,m);
  }
  function house(x,z,ww,dd,hh,rr,hip,windows,main){
   const y=.20,top=y+hh,peak=top+rr,e=spec.overhang;
   box(base,x,.10,z,ww,.20,dd);box(wall,x,y+hh/2,z,ww,hh,dd);
   const l=x-ww/2-e,r=x+ww/2+e,a=z-dd/2-e,b=z+dd/2+e,sh=hip?Math.min(dd*.35,ww*.25):0;
   const L=[l,top,a],R=[r,top,a],B=[r,top,b],A=[l,top,b],P=[l+sh,peak,z],Q=[r-sh,peak,z];
   polygon(roof,[L,P,Q,R]);polygon(roof,[A,B,Q,P]);
   if(hip){polygon(roof,[L,A,P]);polygon(roof,[R,Q,B]);}
   else{polygon(wall,[[x-ww/2,top,z-dd/2],[x-ww/2,top,z+dd/2],[x-ww/2,peak,z]]);polygon(wall,[[x+ww/2,top,z+dd/2],[x+ww/2,top,z-dd/2],[x+ww/2,peak,z]]);}
   for(const side of [-1,1]){
    const zz=z+side*(dd/2+.018);
    for(let i=0;i<windows;i++){
     const xx=x-ww/2+ww*(i+1)/(windows+1),yy=y+hh*.57,wh=Math.min(1.08,hh*.40),wwin=Math.min(1.05,ww/(windows+1)*.58);
     if(main&&side===1&&Math.abs(xx-x)<.65)continue;
     box(dark,xx,yy,zz,wwin+.14,wh+.14,.07);box(trim,xx,yy,zz+side*.04,wwin+.07,wh+.07,.055);box(glass,xx,yy,zz+side*.075,wwin-.08,wh-.08,.035);
     box(trim,xx,yy,zz+side*.10,.055,wh,.05);box(trim,xx,yy-wh/2-.07,zz+side*.095,wwin+.21,.09,.15);
    }
   }
   if(main){box(dark,x,y+hh*.34,z+dd/2+.02,1.08,hh*.68,.08);box(door,x,y+hh*.34,z+dd/2+.075,.87,hh*.64,.06);box(base,x,.12,z+dd/2+.30,1.55,.24,.63);}
   if(main&&spec.chimney)box(mat('brick',0xaaa096),x+ww*.24,peak-.18,z-.30,.54,1.03,.55);
  }
  const mh=h*spec.wallH,rh=h*spec.roofH;
  if(spec.wing){
   const mainW=w*(spec.compound?.62:.72),mainD=d*(spec.compound?.50:.77),mx=-(w-mainW)/2+.2,mz=-(d-mainD)/2+.25;
   house(mx,mz,mainW,mainD,mh,rh,spec.hip,spec.windows,true);
   const wingW=w-mainW-.15,wingD=d*spec.wingRatio;
   house(w/2-wingW/2-.2,d/2-wingD/2-.25,wingW,wingD,mh*.68,rh*.58,false,1,false);
  }else house(0,0,w-.6,d-.5,mh,rh,spec.hip,spec.windows,true);
  const parts=[];
  for(const [material,list] of groups){const geometry=mergeGeometries(list,false);for(const g of list)g.dispose();if(!geometry)throw Error('Original art merge failed');parts.push({geometry,material,matrix:new THREE.Matrix4()});}
  const bounds=new THREE.Box3();for(const p of parts){p.geometry.computeBoundingBox();bounds.union(p.geometry.boundingBox);}
  const size=bounds.getSize(new THREE.Vector3()),mid=bounds.getCenter(new THREE.Vector3());
  for(const p of parts)p.geometry.translate(-mid.x,-bounds.min.y,-mid.z);
  return {id:keyFor(spec.family,spec.index,spec.compound),parts,lodParts:parts,size,scale:1,yaw:0};
 }
 for(let f=0;f<FAMILIES.length;f++)for(let i=0;i<6;i++)for(const c of [false,true]){const a=build(originalVariant(f,i,c));result.set(a.id,a);}
 return {assets:result,get(spec){return result.get(keyFor(spec.family,spec.index,spec.compound));}};
}
