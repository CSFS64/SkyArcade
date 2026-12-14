import {GLTFLoader} from '/vendor/addons/loaders/GLTFLoader.js';
import * as THREE from '/vendor/three.module.js';
import {THERMAL_CLASS} from './thermal.mjs';
// Other players in the shared world: aircraft as seen from the ground, walkers as seen from the air
// and by other walkers. Positions arrive from the server a few times a second; remoteSet smooths them.

function std(color,thermal,extra={}){const m=new THREE.MeshStandardMaterial({color,roughness:.6,...extra});m.userData.thermalClass=thermal;return m;}

// Share the baked geometry + PBR maps, but keep a separate rotor transform per pilot.
let prototype;
export function loadAircraft(){
 return prototype??=new GLTFLoader().loadAsync('/assets/models/aircraft/aircraft.glb').then(({scene})=>{
  const rotor=scene.getObjectByName('Rotor');
  if(!rotor)throw Error('Aircraft has no rotor');
  // Derive the optical mount from the unposed visual asset once. Three.js forward is -Z.
  // Use the propeller shaft's centre and a point 2 cm ahead of the foremost surface.
  scene.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(scene,true),shaft=rotor.getWorldPosition(new THREE.Vector3());
  if(bounds.isEmpty()||![shaft.x,shaft.y,bounds.min.z].every(Number.isFinite))throw Error('Invalid aircraft camera mount');
  scene.userData.fpvMount=[shaft.x,shaft.y,bounds.min.z-.02];
  scene.traverse(o=>{
   if(!o.isMesh)return;
   o.castShadow=o.receiveShadow=true;
   o.material.userData.thermalClass=THERMAL_CLASS.AIRCRAFT;
  });
  return scene;
 }).catch(e=>{prototype=null;throw e;});
}

export function makeAircraftAvatar(){
 const object=new THREE.Group();
 let rotor,rate=0,disposed=false,fpvMount=null;
 const ready=loadAircraft().then(source=>{
  if(disposed)return;
  fpvMount=Object.freeze([...source.userData.fpvMount]);
  const model=source.clone();
  rotor=model.getObjectByName('Rotor');
  object.add(model);
 });
 ready.catch(e=>console.error('Aircraft asset:',e));
 return {object,ready,get fpvMount(){return fpvMount;},dispose(){disposed=true;object.clear();},
  update(dt,speed,power=0){
   // Visual throttle response only. Smooth changes and coast down when power is cut.
   const target=32*Math.sqrt(THREE.MathUtils.clamp(power,0,1));
   rate+=(target-rate)*(1-Math.exp(-dt*(target>rate?5:2.5)));
   if(rotor)rotor.rotation.z=(rotor.rotation.z+rate*dt)%(2*Math.PI);
  }};
}

// A resident on foot (1.75 m): jacket in the player's colour, a walk cycle driven by ground speed.
export function makeWalkerAvatar(color){
 const g=new THREE.Group(),skin=std(0xd2a58a,THERMAL_CLASS.ELECTRONICS),jacket=std(color,THERMAL_CLASS.ELECTRONICS,{roughness:.85}),trousers=std(0x2e3138,THERMAL_CLASS.ELECTRONICS,{roughness:.9}),shoes=std(0x1d1b19,THERMAL_CLASS.WALL);
 const mesh=(geo,m,parent=g)=>{const o=new THREE.Mesh(geo,m);o.castShadow=true;parent.add(o);return o;};
 const limb=(r,len,m,x,y)=>{const pivot=new THREE.Group();pivot.position.set(x,y,0);g.add(pivot);const o=mesh(new THREE.CapsuleGeometry(r,len-2*r,3,8),m,pivot);o.position.y=-len/2;return pivot;};
 const legs=[limb(.075,.88,trousers,-.1,.92),limb(.075,.88,trousers,.1,.92)];
 for(const l of legs){const f=mesh(new THREE.BoxGeometry(.11,.08,.26),shoes,l);f.position.set(0,-.9,.05);}
 const torso=mesh(new THREE.CapsuleGeometry(.19,.38,4,10),jacket);torso.position.y=1.23;torso.scale.set(1,1,.72);
 const arms=[limb(.055,.66,jacket,-.26,1.46),limb(.055,.66,jacket,.26,1.46)];
 for(const a of arms){const h=mesh(new THREE.SphereGeometry(.05,8,6),skin,a);h.position.y=-.68;}
 const head=mesh(new THREE.SphereGeometry(.11,14,10),skin);head.position.y=1.63;head.scale.set(.9,1.08,1);
 const cap=mesh(new THREE.SphereGeometry(.115,12,6,0,Math.PI*2,0,Math.PI/2),trousers);cap.position.y=1.66;
 let phase=0;
 return {object:g,update(dt,speed=0){
  const s=Math.min(1,speed/1.6);phase+=dt*(2.2+speed*1.9);
  const swing=Math.sin(phase)*.55*s;legs[0].rotation.x=swing;legs[1].rotation.x=-swing;arms[0].rotation.x=-swing*.8;arms[1].rotation.x=swing*.8;
  torso.position.y=1.23+Math.abs(Math.cos(phase))*.03*s;head.position.y=torso.position.y+.4;cap.position.y=head.position.y+.03;
 }};
}

// Keeps one avatar per remote id. sync(list) with server poses ({id,x,y,z} plus a quaternion qx..qw or yaw);
// update(dt) eases each avatar toward its latest pose and runs its animation.
export function remoteSet(scene,factory){
 const items=new Map(),q=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0);
 function dispose(e){scene.remove(e.avatar.object);if(e.avatar.dispose){e.avatar.dispose();return;}const mats=new Set();e.avatar.object.traverse(o=>{o.geometry?.dispose();if(o.material)mats.add(o.material);});for(const m of mats)m.dispose();}
 return {
  get size(){return items.size;},
  sync(list,selfId=null){
   const seen=new Set();
   for(const p of list||[]){
    if(!p||p.id===selfId||![p.x,p.y,p.z].every(Number.isFinite))continue;seen.add(p.id);
    let e=items.get(p.id);
    const target=Number.isFinite(p.qw)?new THREE.Quaternion(p.qx,p.qy,p.qz,p.qw):q.setFromAxisAngle(up,(p.yaw||0)+Math.PI).clone();
    if(!e){const avatar=factory(p.color??0xc04040);avatar.object.position.set(p.x,p.y,p.z);avatar.object.quaternion.copy(target);scene.add(avatar.object);e={avatar,p:new THREE.Vector3(),q:new THREE.Quaternion(),speed:0};items.set(p.id,e);}
    e.p.set(p.x,p.y,p.z);e.q.copy(target);e.speed=Number.isFinite(p.speed)?p.speed:0;e.power=Number.isFinite(p.power)?p.power:0;
   }
   for(const [id,e] of items)if(!seen.has(id)){dispose(e);items.delete(id);}
  },
  update(dt){const t=1-Math.exp(-dt*8);for(const e of items.values()){e.avatar.object.position.lerp(e.p,t);e.avatar.object.quaternion.slerp(e.q,t);e.avatar.update(dt,e.speed,e.power);}},
  dispose(){for(const e of items.values())dispose(e);items.clear();}
 };
}
