import * as THREE from '/vendor/three.module.js';
import {mergeGeometries} from '/vendor/addons/utils/BufferGeometryUtils.js';
import {SETTLEMENT_ASSETS} from './settlement-catalog.mjs';
import {mappedTint,materialRepeat,kitParts,kitColor,weatherMaterial,interiorGlass} from './village-visual.mjs';
// Original procedural artwork for the larger settlement buildings: post-war panel blocks, public
// buildings of a village centre, collective-farm structures, a grain elevator, a steel water tower,
// a newer brick house and homestead outbuildings. Generic designs; no real building is reproduced.
// Every asset: front (street side) at model -z, ground at y=0, footprint from settlement-catalog.mjs.
// Few materials per asset (facade, roof, vertex-coloured detail, glass) keep instanced draws low.

const fract=n=>n-Math.floor(n);
const rnd=(a,b,c)=>fract(Math.sin(a*127.1+b*311.7+c*74.7)*43758.5453);

// One facade texture holds several bays and floors so neighbouring windows differ (curtains, glass,
// panel tone). Pixel rows run bottom-up. The roughness map makes glass smooth: lit by the sky in the
// visible view, and read as glazing (heat leaking from rooms) by the thermal shader.
export const FACADES=Object.freeze({
 panel:{bays:8,floors:4,tileW:3.2,tileH:2.8,wall:[192,189,178],jitter:.07,seam:[146,144,136],win:[.2,.8,.3,.84],frame:[214,214,206],curtain:.5,stain:.10},
 panelTall:{bays:8,floors:4,tileW:3.2,tileH:2.8,wall:[208,204,192],jitter:.05,seam:[160,158,150],win:[.16,.84,.28,.86],frame:[232,232,228],curtain:.45,stain:.06},
 school:{bays:6,floors:3,tileW:3.6,tileH:3.6,wall:[222,205,160],jitter:.02,win:[.16,.84,.24,.86],frame:[236,234,226],mullion:2,curtain:.2,stain:.05},
 clinic:{bays:6,floors:2,tileW:3.6,tileH:3.6,wall:[226,226,219],jitter:.02,win:[.2,.8,.26,.84],frame:[240,240,240],mullion:1,curtain:.35,stain:.04},
 brick:{bays:4,floors:2,tileW:3,tileH:3,wall:[150,80,62],jitter:.05,brick:true,win:[.24,.76,.28,.84],frame:[238,238,234],mullion:1,curtain:.55,stain:0},
 barn:{bays:6,floors:1,tileW:4,tileH:3.2,wall:[196,194,184],jitter:.06,win:[.3,.7,.6,.86],frame:[120,116,108],curtain:0,stain:.16,broken:.25},
 store:{bays:4,floors:2,tileW:6,tileH:2.75,wall:[170,167,158],jitter:.05,seam:[132,130,124],curtain:0,stain:.12}
});
export function facadePixels(spec,px=32,py=32){
 const W=spec.bays*px,H=spec.floors*py,color=new Uint8Array(W*H*4),rough=new Uint8Array(W*H*4);
 const glassTones=[[52,62,70],[64,70,66],[44,52,64],[78,74,66],[58,66,78]],curtainTones=[[204,196,170],[188,170,150],[214,210,198],[170,150,130]];
 for(let fy=0;fy<spec.floors;fy++)for(let bx=0;bx<spec.bays;bx++){
  const tone=1+(rnd(bx,fy,1)-.5)*2*spec.jitter,glass=glassTones[Math.floor(rnd(bx,fy,3)*glassTones.length)];
  const curtain=rnd(bx,fy,4)<spec.curtain?curtainTones[Math.floor(rnd(bx,fy,5)*curtainTones.length)]:null,curtainSide=rnd(bx,fy,6)<.5;
  const broken=spec.broken&&rnd(bx,fy,7)<spec.broken;
  for(let y=0;y<py;y++)for(let x=0;x<px;x++){
   const X=bx*px+x,Y=fy*py+y,u=(x+.5)/px,v=(y+.5)/py,i=(Y*W+X)*4;
   let c=spec.wall.map(n=>n*tone*(1+(rnd(X,Y,2)-.5)*.07)),r=236;
   if(spec.brick&&(Y%3===0||(X+(Math.floor(Y/3)%2)*3)%7===0))c=c.map(n=>n*.78+40);
   if(spec.seam&&(y===0||x===0))c=[...spec.seam];
   const win=spec.win;
   if(win&&u>win[0]&&u<win[1]&&v>win[2]&&v<win[3]){
    const fw=2/px,fh=2/py,frame=u<win[0]+fw||u>win[1]-fw||v<win[2]+fh||v>win[3]-fh;
    const mull=spec.mullion===2?Math.abs(u-(win[0]+(win[1]-win[0])/3))<.8/px||Math.abs(u-(win[0]+2*(win[1]-win[0])/3))<.8/px:spec.mullion!==0&&Math.abs(u-.5)<.8/px;
    const transom=spec.mullion===2&&Math.abs(v-(win[2]+(win[3]-win[2])*.72))<.8/py;
    if(frame||mull||transom){c=[...spec.frame];r=140;}
    else if(broken){c=[24,24,24];r=255;}
    else{
     const t=(v-win[2])/(win[3]-win[2]),side=curtainSide?u>.5:u<.5;
     c=curtain&&side?curtain.map(n=>n*(.86+.14*t)):glass.map(n=>n*(.72+.5*t));r=curtain&&side?120:24;
    }
   }else if(win&&spec.stain&&u>win[0]&&u<win[1]&&v<win[2]&&v>win[2]-.3)c=c.map(n=>n*(1-spec.stain*(1-(win[2]-v)/.3)));
   else if(win&&v>win[2]-2/py&&v<win[2]&&u>win[0]-1/px&&u<win[1]+1/px){c=c.map(n=>n*.82);}
   color[i]=Math.min(255,c[0]);color[i+1]=Math.min(255,c[1]);color[i+2]=Math.min(255,c[2]);color[i+3]=255;
   rough[i]=rough[i+1]=rough[i+2]=r;rough[i+3]=255;
  }
 }
 return {color,rough,width:W,height:H};
}
function dataTexture(data,w,h,srgb){
 const t=new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.UnsignedByteType);
 t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;
 t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;return t;
}
const linear=hex=>{const c=new THREE.Color(hex);return [c.r,c.g,c.b];};

// Street-facing wall of buildings that get service drops and gas branches (model space, front at -z).
const ANCHORS={'sa-villa':{front:{x0:-6,x1:6,z:-5,eave:6.6}}};
// Blender-built versions (scripts/blender/settlement-kit.py, node 'sk-<id>' in village-kit.glb) of the
// buildings people walk past; the rest (church, farm, elevator, tower) stay procedural. Wall and roof
// paint per asset; untextured parts share the vertex-coloured detail material.
const KIT_WALL={'sa-panel12':['panel',0xcdcac2],'sa-tower16':['panel',0xc8c7c0],'sa-brick5':['brick',0xc9b3a2],'sa-house2':['plaster',0xe6d4a4],'sa-panel5':['panel',0xd8d4ca],'sa-panel5s':['panel',0xd4d0c4],'sa-panel9':['panel',0xe0dcd2],'sa-school':['plaster',0xe2d2a6],'sa-clinic':['plaster',0xe6e6df],
 'sa-club':['plaster',0xe5cf98],'sa-shop':['plaster',0xd9dfe0],'sa-church':['plaster',0xf1efe8],'sa-barn':['plaster',0xc9c6bb],'sa-hangar':['metalRoof',0xb7b9b3],'sa-store':['plaster',0xb3afa4],'sa-elevator':['panel',0xcac5b9],'sa-tower':['plaster',0xd8d4c8],'sa-council':['brick',0xc9b8a5],'sa-villa':['brick',0xc9b8a5],'sa-kitchen':['plaster',0xe9e6da],'sa-shed':['wood',0x8f7f69]};
const KIT_ROOF={'sa-brick5':0x8c8f8a,'sa-house2':0x7f8380,'sa-church':0x6c8a74,'sa-barn':0xaaa89f,'sa-hangar':0xb7b9b3,'sa-store':0xa3a59e,'sa-school':0x7d9480,'sa-council':0x8a4d3c,'sa-villa':0x6f3b2e,'sa-club':0x9b9d97,'sa-kitchen':0xa8a59b,'sa-shed':0x8c705d,'sa-panel5s':0xaeaca4};
const KIT_PLAIN={trim:0xeeebe2,frame:0xe8e6df,sill:0x9aa0a2,metal:0x8d9295,door:0x5a4836,dark:0x3d3a36,seam:0x8e8b82,sign:0x2f5aa8,flag:0x2d62b4,balcA:0xd2d0c8,balcB:0xb7c4c8,balcC:0xc8c3a8};
export function makeSettlementArt(surfaces={},kit=null){
 const materials=new Map(),result=new Map();
 function mat(key,color,role=key,extra={}){
  const id=key+':'+color+':'+role;if(materials.has(id))return materials.get(id);
  const m=new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(...mappedTint(color,!!surfaces[key])),map:surfaces[key]||null,normalMap:surfaces[key+'Normal']||null,roughnessMap:surfaces[key+'Rough']||null,roughness:.88,metalness:key==='metalRoof'?.12:0,vertexColors:true,normalScale:new THREE.Vector2(.45,.45),envMapIntensity:.65,...extra});
  m.userData.repeat=materialRepeat(key);m.userData.thermalRole=role;materials.set(id,m);return m;
 }
 function facadeMat(name,tint=0xffffff){
  const id='facade:'+name+':'+tint;if(materials.has(id))return materials.get(id);
  const spec=FACADES[name],p=facadePixels(spec);
  const m=new THREE.MeshStandardMaterial({color:tint,map:dataTexture(p.color,p.width,p.height,true),roughnessMap:dataTexture(p.rough,p.width,p.height,false),roughness:1,vertexColors:true,envMapIntensity:.8});
  m.userData.repeat=[spec.bays*spec.tileW,spec.floors*spec.tileH];m.userData.facade=true;m.userData.thermalRole='facade wall';materials.set(id,m);return m;
 }
 const detail=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.86,vertexColors:true,envMapIntensity:.6});detail.userData.thermalRole='concrete';
 const glass=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.16,vertexColors:true,envMapIntensity:1});glass.userData.thermalRole='glass';
 const gold=new THREE.MeshStandardMaterial({color:0xc9a24e,roughness:.32,metalness:.75,vertexColors:true,envMapIntensity:1.1});gold.userData.thermalRole='metalRoof dome';
 const steel=mat('metalRoof',0x76675a,'steel tower');
 const bitumen=mat('foundation',0x56534f,'roof bitumen');
 const concrete=mat('foundation',0xb9b4a8,'concrete');
 const plinth=mat('foundation',0x9d988d,'foundation');

 function build(asset,draw){
  const groups=new Map(),far=new Map(),baseRects=[];
  function push(g,m,isDetail,rgb){
   let geometry=g.index?g.toNonIndexed():g;if(g.index)g.dispose();
   for(const k of Object.keys(geometry.attributes))if(!['position','normal','uv'].includes(k))geometry.deleteAttribute(k);
   if(!geometry.attributes.uv)geometry.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count*2),2));
   const n=geometry.attributes.position.count,colors=new Float32Array(n*3),c=rgb||[1,1,1];
   for(let i=0;i<n;i++)colors.set(c,i*3);
   geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
   const list=groups.get(m)||[];list.push(geometry);groups.set(m,list);
   if(!isDetail){const l=far.get(m)||[];l.push(geometry);far.set(m,l);}
  }
  // Metric UVs: windows of a facade start at the box's own left edge and at floor level y0.
  function metricUV(g,m,y0=0){
   const pos=g.attributes.position,nor=g.attributes.normal,uv=g.attributes.uv,[ru,rv]=m.userData?.repeat||[2,2];
   g.computeBoundingBox();const b=g.boundingBox;
   for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),nx=Math.abs(nor.getX(i)),ny=Math.abs(nor.getY(i));
    if(ny>.5)uv.setXY(i,x/ru,z/ru);
    else if(nx>.5)uv.setXY(i,(z-b.min.z)/ru,(y-y0)/rv);
    else uv.setXY(i,(x-b.min.x)/ru,(y-y0)/rv);
   }
  }
  function box(m,x,y,z,w,h,d,{color,isDetail=false,y0=null,tilt=0}={}){
   const g=new THREE.BoxGeometry(w,h,d);
   if(tilt)g.rotateZ(tilt);
   g.translate(x,y+h/2,z);
   if(m!==detail&&m!==glass&&m!==gold)metricUV(g,m,y0??y);
   push(g,m,isDetail,color?linear(color):null);
  }
  // Planar polygon with a guaranteed outward normal.
  function polygon(m,pts,out,{color,isDetail=false}={}){
   const P=pts.map(p=>new THREE.Vector3(...p)),n=new THREE.Vector3().subVectors(P[1],P[0]).cross(new THREE.Vector3().subVectors(P[2],P[0]));
   if(n.dot(new THREE.Vector3(...out))<0)P.reverse();
   const normal=new THREE.Vector3().subVectors(P[1],P[0]).cross(new THREE.Vector3().subVectors(P[2],P[0])).normalize();
   const axis=Math.abs(normal.y)>.95?new THREE.Vector3(1,0,0):new THREE.Vector3(-normal.z,0,normal.x).normalize(),vv=new THREE.Vector3().crossVectors(normal,axis),[ru,rv]=m.userData?.repeat||[2,2];
   const a=[],u=[];
   for(let i=1;i<P.length-1;i++)for(const p of [P[0],P[i],P[i+1]]){a.push(p.x,p.y,p.z);const d=p.clone().sub(P[0]);u.push(d.dot(axis)/ru,d.dot(vv)/rv);}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(a,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));g.computeVertexNormals();
   push(g,m,isDetail,color?linear(color):null);
  }
  // Gable roof (ridge along x or z) with overhang, soffit and gable walls.
  function gable(roof,wall,cx,cz,w,d,top,rise,{axis='x',over=.4,soffit=0x8a8274}={}){
   const X=axis==='x',half=(X?d:w)/2,drop=over*rise/half,ye=top-drop,yr=top+rise;
   const L=cx-w/2-(X?over:0),R=cx+w/2+(X?over:0),A=cz-d/2-(X?0:over),B=cz+d/2+(X?0:over);
   const eL=cx-w/2-(X?0:over),eR=cx+w/2+(X?0:over),eA=cz-d/2-(X?over:0),eB=cz+d/2+(X?over:0);
   if(X){
    polygon(roof,[[L,ye,eA],[R,ye,eA],[R,yr,cz],[L,yr,cz]],[0,1,-1]);polygon(roof,[[L,ye,eB],[R,ye,eB],[R,yr,cz],[L,yr,cz]],[0,1,1]);
    polygon(detail,[[L,ye,eA],[R,ye,eA],[R,ye,eB],[L,ye,eB]],[0,-1,0],{color:soffit});
    if(wall)for(const s of [-1,1])polygon(wall,[[cx+s*w/2,top,cz-d/2],[cx+s*w/2,top,cz+d/2],[cx+s*w/2,yr,cz]],[s,0,0]);
    for(const s of [-1,1])polygon(detail,[[L,ye,cz+s*(d/2+over)],[L,yr,cz],[L,yr-.18,cz],[L,ye-.18,cz+s*(d/2+over)]],[-1,0,0],{color:soffit,isDetail:true}),polygon(detail,[[R,ye,cz+s*(d/2+over)],[R,yr,cz],[R,yr-.18,cz],[R,ye-.18,cz+s*(d/2+over)]],[1,0,0],{color:soffit,isDetail:true});
   }else{
    polygon(roof,[[eL,ye,A],[eL,ye,B],[cx,yr,B],[cx,yr,A]],[-1,1,0]);polygon(roof,[[eR,ye,A],[eR,ye,B],[cx,yr,B],[cx,yr,A]],[1,1,0]);
    polygon(detail,[[eL,ye,A],[eR,ye,A],[eR,ye,B],[eL,ye,B]],[0,-1,0],{color:soffit});
    if(wall)for(const s of [-1,1])polygon(wall,[[cx-w/2,top,cz+s*d/2],[cx+w/2,top,cz+s*d/2],[cx,yr,cz+s*d/2]],[0,0,s]);
   }
  }
  function hip(roof,cx,cz,w,d,top,rise,{over=.5,soffit=0x8a8274}={}){
   const L=cx-w/2-over,R=cx+w/2+over,A=cz-d/2-over,B=cz+d/2+over,X=w>=d,ye=top-.15,yr=top+rise;
   const inset=Math.min(w,d)/2+over,P=X?[cx-w/2-over+inset,yr,cz]:[cx,yr,cz-d/2-over+inset],Q=X?[cx+w/2+over-inset,yr,cz]:[cx,yr,cz+d/2+over-inset];
   const c=[cx,top,cz],o=p=>[p[0]-c[0],1,p[2]-c[2]];
   if(X){polygon(roof,[[L,ye,A],[R,ye,A],Q,P],o([cx,0,A]));polygon(roof,[[L,ye,B],[R,ye,B],Q,P],o([cx,0,B]));polygon(roof,[[L,ye,A],[L,ye,B],P],o([L,0,cz]));polygon(roof,[[R,ye,A],[R,ye,B],Q],o([R,0,cz]));}
   else{polygon(roof,[[L,ye,A],[L,ye,B],Q,P],o([L,0,cz]));polygon(roof,[[R,ye,A],[R,ye,B],Q,P],o([R,0,cz]));polygon(roof,[[L,ye,A],[R,ye,A],P],o([cx,0,A]));polygon(roof,[[L,ye,B],[R,ye,B],Q],o([cx,0,B]));}
   polygon(detail,[[L,ye,A],[R,ye,A],[R,ye,B],[L,ye,B]],[0,-1,0],{color:soffit});
  }
  function flat(cx,cz,w,d,top,parapet=.6,color=0xb5b0a4){
   box(bitumen,cx,top,cz,w,.3,d);
   for(const s of [-1,1]){box(detail,cx,top,cz+s*(d/2-.12),w,parapet,.25,{color});box(detail,cx+s*(w/2-.12),top,cz,.25,parapet,d,{color});}
  }
  function lathe(m,profile,cx,y,cz,R,H,segments=18,color){
   const g=new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(r*R,h*H)),segments);g.translate(cx,y,cz);push(g,m,false,color?linear(color):null);
  }
  function cylinder(m,cx,y,cz,r,h,{segments=16,color,isDetail=false,top=r,uvScale=true}={}){
   const g=new THREE.CylinderGeometry(top,r,h,segments,1,false);g.translate(cx,y+h/2,cz);
   if(uvScale&&m.userData?.repeat){const [ru,rv]=m.userData.repeat,uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*2*Math.PI*r/ru,uv.getY(i)*h/rv);}
   push(g,m,isDetail,color?linear(color):null);
  }
  const raw=(g,m,isDetail=false,color=null)=>push(g,m,isDetail,color?linear(color):null);
  const ctx={raw,box,polygon,gable,hip,flat,lathe,cylinder,baseRects,mat,facadeMat,detail,glass,gold,steel,bitumen,concrete,plinth};
  draw(ctx);
  // Each asset owns its material instances (textures stay shared): the thermal building frame
  // (its bounding box) is stored per material, and a kitchen and a panel block need different ones.
  const own=new Map(),local=m=>{if(!own.has(m)){const c=m.clone();c.userData={...m.userData};own.set(m,c);}return own.get(m);};
  const merge=source=>{const out=[];for(const [shared,list] of source){const material=local(shared);const geometry=mergeGeometries(list,false);if(!geometry)throw Error('Settlement art merge failed: '+asset.id);out.push({geometry,material,matrix:new THREE.Matrix4()});}return out;};
  const parts=merge(groups),lodParts=merge(far);
  for(const list of groups.values())for(const g of list)g.dispose();
  const bounds=new THREE.Box3();for(const p of parts){p.geometry.computeBoundingBox();bounds.union(p.geometry.boundingBox);}
  const size=bounds.getSize(new THREE.Vector3());
  return {id:asset.id,parts,lodParts,size,scale:1,yaw:0,footprint:{x:asset.width,z:asset.depth},baseRects,anchors:ANCHORS[asset.id]};
 }

 // Panel block: plinth, facade, end walls, entrance canopies and stair windows, loggias, roof.
 function panelBlock(asset,{floors,pitched=false,tall=false}){
  return ctx=>{
   const {box,flat,gable,polygon,baseRects}=ctx,F=facadeMat(tall?'panelTall':'panel'),W=asset.width,D=asset.depth,base=.7,fh=2.8,H=base+floors*fh;
   const sections=Math.max(1,Math.round(W/(tall?14:15))),end=tall?0xc8c4b8:0xb9b6aa;
   baseRects.push({x:0,z:0,w:W,d:D});
   box(plinth,0,0,0,W+.1,base,D+.1);box(F,0,base,0,W,floors*fh,D,{y0:base});
   for(const s of [-1,1])box(detail,s*(W/2+.03),base,0,.06,floors*fh,D+.02,{color:end});
   if(pitched)gable(mat('metalRoof',0xaeaca4,'metalRoof slate'),null,0,0,W,D,H,1.7,{over:.35,soffit:0x9c978c});
   else{flat(0,0,W,D,H,.6,end);}
   if(pitched)for(const s of [-1,1])polygon(detail,[[s*W/2,H,-D/2],[s*W/2,H,D/2],[s*W/2,H+1.7,0]],[s,0,0],{color:end});
   for(let k=0;k<sections;k++){
    const x=-W/2+(k+.5)*W/sections;
    box(detail,x,base+.02,-D/2-.05,1.5,2.25,.12,{color:0x4b4540});
    box(detail,x,base+2.5,-D/2-.8,2.6,.16,1.6,{color:0xa9a598});
    box(detail,x,.0,-D/2-.9,2.4,base,1.8,{color:0x9e998d});box(detail,x,0,-D/2-2.05,1.8,base/2,.5,{color:0x96918a,isDetail:true});baseRects.push({x,z:-D/2-.9,w:2.4,d:1.8});
    for(let f=1;f<floors;f++)box(glass,x,base+f*fh-.45,-D/2-.04,1.1,.9,.08,{color:0x4a5560,isDetail:true});
    box(detail,x,base,-D/2-.02,1.6,floors*fh,.05,{color:end,isDetail:true});
    if(!pitched)box(detail,x+(k%2?1.2:-1.2),H+.3,0,2.2,1.8,2.6,{color:0xb0ab9e,isDetail:true});
   }
   // Loggias and balconies: the back always, the front on tall blocks; residents glaze some.
   const bays=Math.round(W/3.2),colors=[0xd2d0c8,0xb7c4c8,0xc8c3a8,0xd8d4cc];
   for(const side of tall?[-1,1]:[1])for(let b=0;b<bays;b++){
    const x=-W/2+(b+.5)*3.2,section=Math.floor((b+.5)/bays*sections),mid=-W/2+(section+.5)*W/sections;
    if(side<0&&Math.abs(x-mid)<2.5)continue;
    if((b+(side>0?0:1))%3!==1)continue;
    for(let f=1;f<floors;f++){
     const y=base+f*fh,z=side*(D/2+.62),glazed=rnd(b,f,side+9)<.42,c=colors[Math.floor(rnd(b,f,side+11)*colors.length)];
     box(detail,x,y-.1,z,2.7,.14,1.24,{color:0xa7a397,isDetail:true});
     box(detail,x,y+.04,side*(D/2+1.2),2.7,1.0,.09,{color:c,isDetail:true});
     for(const s of [-1,1])box(detail,x+s*1.32,y+.04,z,.08,1.0,1.2,{color:c,isDetail:true});
     if(glazed)box(glass,x,y+1.04,side*(D/2+1.2),2.6,1.5,.06,{color:0x667078,isDetail:true});
    }
   }
  };
 }
 const draws={
  'sa-panel5':panelBlock(SETTLEMENT_ASSETS.find(a=>a.id==='sa-panel5'),{floors:5}),
  'sa-panel5s':panelBlock(SETTLEMENT_ASSETS.find(a=>a.id==='sa-panel5s'),{floors:5,pitched:true}),
  'sa-panel9':panelBlock(SETTLEMENT_ASSETS.find(a=>a.id==='sa-panel9'),{floors:9,tall:true}),
  'sa-panel12':panelBlock(SETTLEMENT_ASSETS.find(a=>a.id==='sa-panel12'),{floors:12,tall:true}),
  'sa-tower16':panelBlock(SETTLEMENT_ASSETS.find(a=>a.id==='sa-tower16'),{floors:16,tall:true}),
  // Without the Blender kit these two fall back to plain panel volumes of the same footprint.
  'sa-brick5':panelBlock(SETTLEMENT_ASSETS.find(a=>a.id==='sa-brick5'),{floors:5,pitched:true}),
  'sa-house2':panelBlock(SETTLEMENT_ASSETS.find(a=>a.id==='sa-house2'),{floors:2,pitched:true}),
  'sa-school':({box,hip,gable,baseRects})=>{
   const F=facadeMat('school'),roof=mat('metalRoof',0x7d9480,'metalRoof'),H=.6+3*3.6;
   baseRects.push({x:0,z:-8,w:54,d:14},{x:0,z:7,w:20,d:16});
   box(plinth,0,0,-8,54.1,.6,14.1);box(F,0,.6,-8,54,10.8,14,{y0:.6});hip(roof,0,-8,54,14,H,2.6,{over:.6});
   box(plinth,0,0,7,20.1,.6,16.1);box(F,0,.6,7,20,7.2,16,{y0:.6});gable(roof,mat('plaster',0xe2d2a6),0,7,20,16,7.8,2.2,{axis:'z',over:.4});
   box(detail,0,0,-15.6,9,.6,3.2,{color:0xa4a093});box(detail,0,0,-17.45,7,.3,.5,{color:0x9b978b});baseRects.push({x:0,z:-15.6,w:9,d:3.2});
   for(const s of [-2,-.67,.67,2])box(detail,s*1.9,.6,-16.6,.5,3.45,.5,{color:0xeeebe2,isDetail:true});
   box(detail,0,4.05,-15.8,9,.45,3.4,{color:0xe9e6dc});box(detail,0,.6,-15.03,2.2,2.6,.1,{color:0x5a4c3e});
   box(detail,-12,0,-18.4,.12,10,.12,{color:0xd8d8d8,isDetail:true});
  },
  'sa-clinic':({box,flat,baseRects})=>{
   const F=facadeMat('clinic');baseRects.push({x:0,z:0,w:36,d:13});
   box(plinth,0,0,0,36.1,.6,13.1);box(F,0,.6,0,36,7.2,13,{y0:.6});flat(0,0,36,13,7.8,.7,0xd8d8d2);
   box(detail,5,3.3,-7.4,5,.25,2.2,{color:0xe4e4e0});for(const s of [-1,1])box(detail,5+s*2.2,.0,-8.3,.3,3.3,.3,{color:0xe8e8e4,isDetail:true});
   box(glass,5,.62,-6.55,2.2,2.4,.1,{color:0x3d4a52});box(detail,5,0,-7.7,5.4,.6,2.4,{color:0xa29e92});box(detail,5,0,-9.15,4.2,.3,.5,{color:0x9b978b});baseRects.push({x:5,z:-7.7,w:5.4,d:2.4});
   box(detail,-14,7.8,-2,1.6,1.4,2,{color:0xc9c9c2,isDetail:true});
  },
  'sa-club':({box,polygon,gable,cylinder,flat,baseRects})=>{
   const wall=mat('plaster',0xe5cf98,'plaster'),roof=mat('metalRoof',0x9b9d97,'metalRoof'),trim=0xf2eee2;
   baseRects.push({x:0,z:1,w:20,d:22},{x:0,z:-11,w:14,d:2});
   box(plinth,0,0,1,20.1,.7,22.1);box(wall,0,.7,1,20,9,22);gable(roof,null,0,1,20,22,9.7,3.4,{axis:'z',over:.4});
   polygon(wall,[[-10,9.7,-10],[10,9.7,-10],[0,13.1,-10]],[0,0,-1]);polygon(wall,[[-10,9.7,12],[10,9.7,12],[0,13.1,12]],[0,0,1]);
   for(const s of [-1,1]){box(wall,s*12.5,.0,3,5,5.6,14);flat(s*12.5,3,5,14,5.6,.5,trim);
    for(let k=0;k<4;k++)box(glass,s*10.04,1.8,-6+k*5,.08,5.2,1.5,{color:0x46525a,isDetail:true});}
   box(detail,0,0,-12,15,.7,4.5,{color:0xb4afa3});box(detail,0,0,-14.5,12,.45,.55,{color:0xa8a397});box(detail,0,0,-14.95,11,.22,.45,{color:0xa8a397});baseRects.push({x:0,z:-12,w:15,d:4.5});
   for(let k=0;k<6;k++)cylinder(detail,-6.25+k*2.5,.7,-13.2,.38,6.6,{color:trim,isDetail:k%5!==0,segments:12});
   box(detail,0,7.3,-12.1,15,.9,4.3,{color:trim});
   polygon(detail,[[-7.5,8.2,-14.25],[7.5,8.2,-14.25],[0,10.6,-14.25]],[0,0,-1],{color:trim});
   gable(roof,null,0,-12.1,15,4.3,8.2,2.4,{axis:'z',over:.1});
   for(const s of [-1,1,0])box(detail,s*3,.7,-10.05,s?1.6:2,3.2,.12,{color:0x6a523c});
  },
  'sa-shop':({box,flat,baseRects})=>{
   const wall=mat('plaster',0xd9dfe0,'plaster');baseRects.push({x:0,z:0,w:16,d:10});
   box(plinth,0,0,0,16.1,.5,10.1);box(wall,0,.5,0,16,3.7,10);flat(0,0,16,10,4.2,.55,0xd2d7d6);
   for(const x of [-5.2,0,5.2])box(glass,x,1.0,-5.04,3.2,2.1,.1,{color:0x3e4a50});
   box(detail,2.6,.5,-5.06,1.2,2.4,.1,{color:0x705c48});box(detail,0,3.35,-5.15,13,.75,.18,{color:0x2f5aa8});
   box(detail,0,0,-5.8,7,.5,1.4,{color:0x9e9a8f});box(detail,0,0,-6.75,5,.25,.5,{color:0x96928a});baseRects.push({x:0,z:-5.8,w:7,d:1.4});box(detail,0,3.0,-5.9,7,.12,1.6,{color:0x8d9093,isDetail:true});
   box(detail,7,.5,5.6,1.2,1.2,1.2,{color:0x8a7454,isDetail:true});
  },
  'sa-council':({box,hip,baseRects})=>{
   const F=facadeMat('brick',0xffffff),roof=mat('metalRoof',0x8a4d3c,'metalRoof');baseRects.push({x:0,z:0,w:20,d:12});
   box(plinth,0,0,0,20.2,.6,12.2);box(F,0,.6,0,20,6,12,{y0:.6});hip(roof,0,0,20,12,6.6,2.4,{over:.6});
   for(const s of [-1,1])box(detail,s*1.6,.5,-7.2,.35,3.1,.35,{color:0xe2ded2,isDetail:true});
   box(detail,0,3.6,-6.6,4,.25,1.8,{color:0xdedad0});box(detail,0,0,-6.9,4,.6,1.8,{color:0xa29e92});box(detail,0,0,-8.05,3.2,.3,.5,{color:0x9b978b});baseRects.push({x:0,z:-6.9,w:4,d:1.8});box(detail,0,.6,-6.04,1.5,2.4,.1,{color:0x5a4836});
   box(detail,6,0,-8.5,.12,9,.12,{color:0xcfcfcf,isDetail:true});box(detail,6.7,7.6,-8.5,1.3,.8,.04,{color:0x2d62b4,isDetail:true});
  },
  'sa-church':({box,polygon,gable,lathe,cylinder,baseRects})=>{
   const wall=mat('plaster',0xf1efe8,'plaster'),roof=mat('metalRoof',0x6c8a74,'metalRoof'),onion=[[.72,0],[.94,.16],[1,.36],[.86,.6],[.52,.8],[.2,.93],[.07,1],[.035,1.12],[0,1.13]];
   baseRects.push({x:0,z:0,w:9,d:15},{x:0,z:-10.5,w:5.4,d:5.4},{x:0,z:9.5,w:7,d:4});
   box(plinth,0,0,0,9.2,.6,15.2);box(wall,0,.6,0,9,7.4,15);gable(roof,null,0,0,9,15,8,3,{axis:'z',over:.35});
   for(const s of [-1,1])polygon(wall,[[-4.5,8,s*7.5],[4.5,8,s*7.5],[0,11,s*7.5]],[0,0,s]);
   for(const s of [-1,1])for(const z of [-4,0,4])box(detail,s*4.54,3.2,z,.08,2.6,1,{color:0x3d3a36,isDetail:true});
   box(plinth,0,0,-10.5,5.6,.6,5.6);box(wall,0,.6,-10.5,5.4,13.6,5.4);
   for(const s of [-1,1]){box(detail,s*2.74,11,-10.5,.08,2,1.1,{color:0x2c2a28,isDetail:true});box(detail,0,11,-10.5+s*2.74,1.1,2,.08,{color:0x2c2a28,isDetail:true});}
   box(detail,0,.6,-13.24,1.6,2.8,.1,{color:0x5b4632});box(detail,0,14.2,-10.5,6,.35,6,{color:0xe8e5dc});
   cylinder(wall,0,14.55,-10.5,1.5,2,{segments:16});lathe(gold,onion,0,16.5,-10.5,1.9,3.4,18);
   cylinder(wall,0,10.6,0,2.5,3.2,{segments:18});lathe(gold,onion,0,13.8,0,2.9,4.6,20);
   for(const [y0,z,h] of [[19.9,-10.5,2.6],[18.9,0,2.8]]){box(gold,0,y0,z,.12,h,.12);box(gold,0,y0+h*.62,z,1,.1,.1);box(gold,0,y0+h*.3,z,.7,.1,.1,{tilt:-.35});}
   const apse=new THREE.CylinderGeometry(3.5,3.5,7,16,1,false,-Math.PI/2,Math.PI);apse.translate(0,4.1,7.5);
   const uv=apse.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*11/2,uv.getY(i)*7/2);
   ctx_push(apse,wall);
   const cone=new THREE.ConeGeometry(3.8,1.8,16,1,false,-Math.PI/2,Math.PI);cone.translate(0,8.5,7.5);ctx_push(cone,roof);
   box(plinth,0,0,9,7.2,.6,3.8);
  },
  'sa-barn':({box,gable,baseRects})=>{
   const F=facadeMat('barn'),wall=mat('plaster',0xc9c6bb,'plaster'),roof=mat('metalRoof',0xaaa89f,'metalRoof slate');
   baseRects.push({x:0,z:0,w:72,d:12});
   box(plinth,0,0,0,72.1,.4,12.1);box(F,0,.4,0,72,3.2,12,{y0:.4});gable(roof,wall,0,0,72,12,3.6,2.4,{over:.45,soffit:0x7d786d});
   for(const s of [-1,1]){box(detail,s*36.04,.4,0,.1,3,3.4,{color:0x5d5246});box(detail,s*37.4,0,0,2.6,.3,4,{color:0x8a8070,isDetail:true});}
   for(let k=-3;k<=3;k++)box(detail,k*9.5,5.8,0,1.4,.9,1.4,{color:0x8f8b82,isDetail:true});
  },
  'sa-hangar':({polygon,box,baseRects})=>{
   const roof=mat('metalRoof',0xb7b9b3,'metalRoof'),r=9,N=18;baseRects.push({x:0,z:0,w:30,d:18});
   const g=new THREE.CylinderGeometry(r,r,30,N*2,1,true,0,Math.PI);g.rotateZ(Math.PI/2);
   const uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*Math.PI*r/2,uv.getY(i)*15);ctx_push(g,roof);
   for(const s of [-1,1]){const pts=[];for(let i=0;i<=N;i++){const a=Math.PI*i/N;pts.push([s*15,r*Math.sin(a),r*Math.cos(a)]);}polygon(roof,pts,[s,0,0]);
    box(detail,s*15.06,0,0,.1,5.5,7,{color:0x4a4640});}
   box(plinth,0,0,0,30.4,.25,18.2);
  },
  'sa-store':({box,gable,baseRects})=>{
   const F=facadeMat('store'),roof=mat('metalRoof',0xa3a59e,'metalRoof'),wall=mat('plaster',0xb3afa4,'plaster');baseRects.push({x:0,z:0,w:48,d:20});
   box(plinth,0,0,0,48.1,.4,20.1);box(F,0,.4,0,48,5.5,20,{y0:.4});gable(roof,wall,0,0,48,20,5.9,3.4,{over:.5,soffit:0x77736a});
   for(const x of [-12,12])box(detail,x,.4,-10.05,4.4,4.4,.12,{color:0x6b665c});
   box(detail,0,0,-11.5,40,.35,3,{color:0x9c978a,isDetail:true});
  },
  'sa-elevator':({box,cylinder,flat,baseRects})=>{
   baseRects.push({x:-11,z:0,w:8,d:10},{x:5,z:0,w:22,d:11});
   box(plinth,-11,0,0,8.2,.5,10.2);box(concrete,-11,.5,0,8,37.5,10);flat(-11,0,8,10,38,.6,0xaaa598);
   for(let y=4;y<36;y+=3.6)for(const s of [-1,1])box(glass,-11+s*2,y,-5.04,1,1,.08,{color:0x3c4246,isDetail:true});
   for(const x of [-4.3,1.1,6.5,11.9])for(const z of [-2.7,2.7])cylinder(concrete,x,0,z,2.7,26,{segments:14});
   box(concrete,3.8,26,0,19.6,3.2,4.2);flat(3.8,0,19.6,4.2,29.2,.5,0xaaa598);
   box(concrete,-11,0,-6.5,6,7,3,{});box(detail,-11,7,-6.5,6.2,.3,3.2,{color:0x6b6863});
   box(detail,-4,30,-.0,6,1.6,1.6,{color:0x9a958a,isDetail:true});
  },
  'sa-tower':({cylinder,lathe,baseRects})=>{
   baseRects.push({x:0,z:0,w:3,d:3});
   cylinder(concrete,0,0,0,1.5,.6,{segments:14});cylinder(steel,0,.6,0,.75,16.4,{segments:12});
   lathe(steel,[[.4,0],[1,1]],0,15.4,0,1.9,1.6,16);cylinder(steel,0,17,0,1.9,5,{segments:16});
   lathe(steel,[[1.05,0],[.2,.9],[0,1]],0,22,0,1.95,1.5,16);cylinder(steel,0,23.4,0,.06,1.4,{segments:4,color:0x444444,isDetail:true});
   cylinder(detail,1.92,22,0,.05,.05,{segments:4,isDetail:true});
  },
  'sa-villa':({box,hip,baseRects})=>{
   const F=facadeMat('brick'),roof=mat('metalRoof',0x6f3b2e,'metalRoof'),H=.6+6;
   baseRects.push({x:0,z:.5,w:12,d:11});
   box(plinth,0,0,.5,12.1,.6,11.1);box(F,0,.6,.5,12,6,11,{y0:.6});hip(roof,0,.5,12,11,H,2.7,{over:.55,soffit:0xdedad0});
   box(detail,0,0,-5.6,4.4,.6,1.6,{color:0xb6b0a3});box(detail,0,0,-6.65,3.4,.3,.5,{color:0xaaa497});baseRects.push({x:0,z:-5.6,w:4.4,d:1.6});for(const s of [-1,1])box(detail,s*1.9,.6,-5.6,.3,2.9,.3,{color:0xf0ede4,isDetail:true});
   box(detail,0,3.5,-5.6,4.4,.2,1.6,{color:0xe8e4da});for(const s of [-1,1])box(detail,s*2.15,3.7,-5.6,.06,1,1.6,{color:0x353535,isDetail:true});box(detail,0,3.7,-6.38,4.4,1,.06,{color:0x353535,isDetail:true});
   box(detail,0,.6,-5.03,1.3,2.4,.08,{color:0x4e3a2a});box(detail,3.6,6.5,2.5,.7,2.4,.7,{color:0x8e4a38});
  },
  'sa-kitchen':({box,gable,baseRects})=>{
   const wall=mat('plaster',0xe9e6da,'plaster'),roof=mat('metalRoof',0xa8a59b,'metalRoof slate');baseRects.push({x:0,z:0,w:5,d:4});
   box(detail,0,0,0,5.1,.3,4.1,{color:0x9d988d});box(wall,0,.3,0,5,2.2,4);gable(roof,wall,0,0,5,4,2.5,1.1,{over:.3,soffit:0x8a7c68});
   box(detail,-1,1.1,-2.03,.8,.8,.06,{color:0x48525a});box(detail,1.1,.3,-2.03,.8,1.9,.06,{color:0x5d6b74});box(detail,1.6,3,.6,.45,1.1,.45,{color:0x9b5a45});
  },
  'sa-shed':({box,gable,baseRects})=>{
   const wall=mat('wood',0x8f7f69,'wood'),roof=mat('metalRoof',0x8c705d,'metalRoof');baseRects.push({x:0,z:0,w:8,d:5});
   box(detail,0,0,0,8.1,.2,5.1,{color:0x8f897d});box(wall,0,.2,0,8,2.4,5);gable(roof,wall,0,0,8,5,2.6,1.1,{over:.35,soffit:0x5f5040});
   box(detail,-1.2,.2,-2.53,2.4,2.1,.06,{color:0x5a4a3a});box(detail,2.6,1.4,-2.53,.6,.5,.06,{color:0x2e2e2e,isDetail:true});
  }
 };
 function kitAsset(asset){
  const name='sk-'+asset.id;if(!kit?.getObjectByName(name))return null;
  // Per-asset material instances, as for the procedural assets (thermal building frames are per material).
  const own=new Map(),local=m=>{if(!own.has(m)){const c=m.clone();c.userData={...m.userData};own.set(m,c);}return own.get(m);};
  const [wk,wc]=KIT_WALL[asset.id]||['plaster',0xd8d4c8],wall=mat(wk,wc,wk==='panel'?'plaster':wk),roof=mat('metalRoof',KIT_ROOF[asset.id]??0xa3a59e,'metalRoof'),eave=mat('wood',0x8a7b6c,'wood');
  const tex={wall,roof,ridge:roof,base:plinth,concrete:mat('panel',0xd6d1c6,'concrete'),bitumen,boards:wk==='wood'?wall:eave,fascia:eave,soffit:eave,chimney:mat('brick',0xb07a66,'brick'),glass,gold,steel};
  // First-person shading on the per-asset clones (no-ops in the flight view).
  const residential=asset.kind==='apartment'?asset:null;
  const shade={wall:m=>weatherMaterial(m,{residential,panel:wk==='panel'}),roof:m=>weatherMaterial(m,{kind:1,strength:.8}),ridge:m=>weatherMaterial(m,{kind:1,strength:.8}),base:m=>weatherMaterial(m,{kind:2,strength:.7,residential}),
   concrete:m=>weatherMaterial(m,{kind:2,strength:.7,residential}),boards:m=>weatherMaterial(m,{strength:.7}),chimney:m=>weatherMaterial(m,{kind:2,strength:.8}),glass:m=>interiorGlass(m)};
  const k=kitParts(THREE,mergeGeometries,kit,name,role=>tex[role]?{material:(shade[role]||(m=>m))(local(tex[role])),ao:role==='wall'?.35:role==='concrete'?.6:1}:KIT_PLAIN[role]!==undefined?{material:local(detail),color:kitColor(KIT_PLAIN[role])}:null);
  if(!k)return null;
  return {id:asset.id,kit:true,scale:1,yaw:0,footprint:{x:asset.width,z:asset.depth},...k,anchors:k.anchors||ANCHORS[asset.id]};
 }
 // Raw geometry helper for the few shapes built outside box/polygon (apse, cone, hangar shell).
 let ctx_push=null;
 for(const asset of SETTLEMENT_ASSETS){
  const draw=draws[asset.id];if(!draw)throw Error('No settlement art for '+asset.id);
  const fromKit=kitAsset(asset);if(fromKit){result.set(asset.id,fromKit);continue;}
  const built=build(asset,ctx=>{ctx_push=(g,m,isDetail=false,color=null)=>ctx.raw(g,m,isDetail,color);draw(ctx);});
  result.set(asset.id,built);
 }
 return {assets:result,get(id){return result.get(id);},materials:[...materials.values(),detail,glass,gold]};
}
