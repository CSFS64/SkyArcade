import {World,Body,Vec3,Quaternion,Box,Plane,SAPBroadphase} from 'cannon-es';
import {roofPanels,roofPanelPose} from './public/building-damage.mjs';

const DT=1/120,STRIDE=8,MAX_TICKS=720;
const frameMs=DT*STRIDE*1000;
const qx=a=>{const q=new Quaternion();q.setFromAxisAngle(new Vec3(1,0,0),a);return q;};
const quant=n=>Math.round(n*10000)/10000;

export function simulateRoofPanels(building,at,releases,impact){
 const world=new World({gravity:new Vec3(0,-9.81,0),allowSleep:true});
 world.broadphase=new SAPBroadphase(world);
 world.solver.iterations=15;
 world.defaultContactMaterial.friction=.58;
 world.defaultContactMaterial.restitution=.12;

 const floor=new Body({mass:0,position:new Vec3(0,building.floor??0,0)});
 floor.addShape(new Plane(),new Vec3(),qx(-Math.PI/2));world.addBody(floor);

 // Abstract game supports below retained eave sections: stable tops catch
 // debris without a collision proxy secretly occupying the entire building.
 const panels=roofPanels(building),dynamic=new Map(),all=new Map();
 const selected=new Set(releases);
 for(const p of panels){
  const previous=roofPanelPose(building,p.id,at),released=selected.has(p.id),moves=Boolean(previous||released);
  const center=previous?.center??p.center;
  const body=new Body({mass:moves?1.8:0,position:new Vec3(...center),linearDamping:.14,angularDamping:.23,sleepSpeedLimit:.1,sleepTimeLimit:.65});
  if(previous){
   body.quaternion.set(...previous.q);
   const recent=roofPanelPose(building,p.id,at-40);
   if(recent)body.velocity.set(...center.map((x,i)=>(x-recent.center[i])/.04));
  }
  body.addShape(new Box(new Vec3(...p.half)),new Vec3(),qx(p.tilt));world.addBody(body);all.set(body,p.id);
  if(moves)dynamic.set(p.id,{body,frames:[]});
  else{
   const side=p.side?building.z1:building.z0;
   const ledge=new Body({mass:0,position:new Vec3(p.center[0],building.eave-.36,side)});
   ledge.addShape(new Box(new Vec3(p.half[0],.20,.10)));world.addBody(ledge);
  }
  if(released){
   // A deliberately fictional, bounded release nudge. Gravity and contacts
   // determine the rest; this does not calculate blast pressure or materials.
   const [x,y,z]=impact,arm=new Vec3(
    Math.max(-p.half[0]*.76,Math.min(p.half[0]*.76,x-center[0])),
    Math.max(-.5,Math.min(.3,y-center[1])),
    Math.max(-.76,Math.min(.76,z-center[2])));
   if(Math.abs(arm.x)+Math.abs(arm.z)<.1)arm.x=p.half[0]*.36;
   const out=p.side?1:-1;
   body.applyImpulse(new Vec3(arm.x<0?-.45:.45,.26,out*.62),arm);
  }
 }

 const contacts={floor:0,panel:0,other:0};let steps=0;
 for(let tick=0;tick<=MAX_TICKS;tick++){
  if(tick%STRIDE===0){
   for(const {body,frames} of dynamic.values()){
    const {position:p,quaternion:q}=body;
    frames.push([p.x,p.y,p.z,q.x,q.y,q.z,q.w].map(quant));
   }
   if(tick>=STRIDE&&[...dynamic.values()].every(x=>x.body.sleepState===Body.SLEEPING))break;
  }
  world.step(DT);steps++;
  for(const {bi,bj} of world.contacts){
   if(!bi.mass&&!bj.mass)continue;
   if(bi===floor||bj===floor)contacts.floor++;
   else if(all.has(bi)&&all.has(bj))contacts.panel++;
   else contacts.other++;
  }
 }
 return {at,frameMs,tracks:Object.fromEntries([...dynamic].map(([id,v])=>[id,v.frames])),contacts,steps};
}
