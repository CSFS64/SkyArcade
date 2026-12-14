// Optional civilian background artwork. All models are local static GLBs.
const mint=(id,title,length,hash,kind='car')=>({id,title,length,kind,license:'CC0-1.0',author:'Mint',page:'https://mint.gg/free-3d-models/'+id,url:'https://cdn.mint.gg/owned-artifacts/'+hash});
const sketch=(id,title,length,uid,slug,author,kind='car')=>({id,title,length,kind,uid,author,license:'CC-BY-4.0',page:'https://sketchfab.com/3d-models/'+slug+'-'+uid});
export const VEHICLE_ART=Object.freeze([
 mint('realistic-modern-car','Realistic Modern Car',4.5,'a60a5a2cef62fb81063937cdadca51d8dce06bd6f2336c466f22bbfd9282a922'),
 mint('gray-station-wagon','Gray Station Wagon',4.6,'a59d09a355b4f8795de2553823af69845332dc06c9949f6e5d52093811ecf702'),
 mint('compact-cargo-van','Compact Cargo Van',4.1,'bea2c3c6534c03a9f603fcdc10938fce1fc1c11112679aa1fdd5c2d1345409bc','van'),
 mint('cargo-lorry','Cargo Lorry',6.1,'d4ff61df8cf4f373b0191b39982d73d551e220c262ae2b18283d61ace3b98137','truck'),
 mint('day-cab-semi-truck','Day Cab Semi Truck',5.8,'6d5c2d1900e4f997261c040180b91576be85675285662e5c822407b9733896f1','truck'),
 sketch('lada-2107','LADA VAZ 2107',4.2,'08919ffc20a149e487165902114e1e91','lada-vaz-2107','dograaman999'),
 sketch('trinity-03',"Trinity '03",4.6,'32ac065960334899afc8ff6fbb2d79ee','trinity-03-low-poly-model','Daniel Zhabotinsky'),
 sketch('lct-3000',"LCT 3000 '95",6.1,'663a0953c038434a918cb85725c88ffa','lct-3000-95-low-poly-model','Daniel Zhabotinsky','truck'),
 mint('container-truck','Container Truck',13,'657944e3da6e791031da1c62c2ef25e7a214a29faf42993779620d193dabf622','truck'),
 mint('refrigerated-truck','Refrigerated Truck',6.2,'5f74924a73c0fe0d787da8537c58899e7eeb50e130804a7309c904a9979d3e80','truck')
]);
export const vehicleURL=a=>'/assets/models/vehicles/'+a.id+'.glb';
export const VEHICLE_LIMIT=36;
export const VEHICLE_SOURCE_TRIANGLES=24000;

// Pick one visual junction occupant or one eligible approach, deterministically.
// A car clearing the junction must finish before the next car can enter.
export function visualJunctionOwner(previous,clearing,waiting){
 if(clearing.length)return clearing.includes(previous)?previous:clearing[0];
 const eligible=waiting.filter(v=>v.exitClear);
 const retained=eligible.find(v=>v.car===previous);
 if(retained)return retained.car;
 eligible.sort((a,b)=>b.wait-a.wait||a.distance-b.distance||a.car.id-b.car.id);
 return eligible[0]?.car??null;
}

// Three r180's built-in vertex shader exposes UV sets 0 through 3.
// Keep the base colour, metallic/roughness, normal and emissive maps intact.
// AO is optional for decorative art; discard only an unsupported AO channel.
export function prepareVehicleMaterial(material,geometries=[]){
 const ignored=[];
 for(const [name,texture] of Object.entries(material)){
  if(!texture?.isTexture||name==='envMap')continue;
  const channel=texture.channel??0;
  const supported=Number.isInteger(channel)&&channel>=0&&channel<=3;
  const attribute=channel===0?'uv':'uv'+channel;
  const present=supported&&geometries.every(g=>{
   const uv=g.attributes[attribute],position=g.attributes.position;
   return uv&&position&&uv.itemSize===2&&uv.count===position.count;
  });
  if(present)continue;
  if(name==='aoMap')ignored.push({name,channel,texture});
  else throw Error('Unsupported vehicle texture UV: '+name+' channel '+channel+(supported?' (missing or invalid '+attribute+')':''));
 }
 // Do not mutate the material until every required texture has been checked.
 for(const {name} of ignored)material[name]=null;
 if(material.transparent)material.forceSinglePass=true;
 if(ignored.length)material.needsUpdate=true;
 return ignored;
}
export const VEHICLE_PART_LIMIT=64;
export const VEHICLE_BATCH_LIMIT=12;

// Warm tyre tracks for the LWIR view: two strips per vehicle behind its wheels, drawn additively into the
// temperature target only while the thermal view is on, cooling exponentially.
export const TYRE_TRAIL=Object.freeze({heatK:2.5,tauS:9,keepS:30,stepM:1.5,widthM:.26,maxCars:16,rangeM:450});
export function trailOffset(kind){return kind==='truck'?1.0:kind==='van'?.84:.78;}
// Two quads per segment (left and right tyre). Points are {x,y,z,yaw,t}; y is the ground under the vehicle.
export function buildTrailQuads(points,half,width,out,start){
 let v=start;
 for(let i=0;i+1<points.length;i++){
  const a=points[i],b=points[i+1];
  for(const side of [-1,1]){
   for(const [p,e] of [[a,-1],[a,1],[b,1],[b,-1]]){
    const lx=Math.cos(p.yaw),lz=-Math.sin(p.yaw),off=side*half+e*width/2,x=p.x+lx*off,z=p.z+lz*off;
    out.position[v*3]=x;out.position[v*3+1]=p.y+.07;out.position[v*3+2]=z;out.birth[v]=p.t;out.edge[v]=e;v++;
   }
  }
 }
 return v;
}

export const PARKED_CARS=Object.freeze(['lada-2107','lada-2107','trinity-03','gray-station-wagon','realistic-modern-car','compact-cargo-van']);
