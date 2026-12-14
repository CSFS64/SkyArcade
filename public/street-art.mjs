import {KIT_FOOTPRINTS} from './kit-footprints.mjs';
import {nearGroundHeight,footingHeights,villageMask} from './countryside-layout.mjs';

// Companion meshes for village-kit.glb. Model -Z faces the street, X runs along it.
// Ranges are measured to the fixture, not the centre of a 60 m apartment block.
export const STREET_LIMITS = {
 market: [5, 135], school: [3, 155], council: [3, 125], club: [3, 155], clinic: [3, 135],
 cellar:[26,49], rainpipe:[16,86], blanket:[10,69], cycle:[6,49], marigolds:[10,52], sapling:[8,36],
 vestibule: [18, 76], notices: [12, 50], condenser: [26, 87],
 geranium: [26, 47], fretwork: [36, 62], mailbox: [16, 42], flag: [4, 160]
};

export function streetFixtures(asset, random) {
 const front=asset.anchors?.front;
 if(!asset.kit||!front)return [];
 const {x0,x1,z}=front, w=x1-x0,mid=(x0+x1)*.5, out=[];
 function place(id,x=0,y=0,depth=0,scale=1){
  out.push({id,x:mid+x,y,z:z-depth,scale});
 }
 // The landings in settlement-kit.py already include the top step and canopy.
 switch(asset.id){
  case 'sa-shop':
   place('market');
   place('notices',-2.03,2.32);
   break;
  case 'sa-school':
   place('school',0,4.57);
   place('notices',-2.51,2.12);
   place('flag',-12,9.85,3.4);
   break;
  case 'sa-club':
   place('club',0,7.75,2.41);
   place('notices',-4.73,2.14);
   place('notices',4.73,2.14);
   break;
  case 'sa-clinic':
   place('clinic',5,4.08);
   place('notices',6.89,2.12);
   for(const x of [-13.5,-4.5,13.5])place('condenser',x,4.62);
   break;
  case 'sa-council':
   place('council',0,4.15);
   place('notices',1.77,2.11);
   place('flag',6,8.85,2.5);
   break;
  case 'sa-panel5': case 'sa-panel5s': case 'sa-panel9': case 'sa-panel12': case 'sa-tower16': case 'sa-brick5': case 'sa-house2': {
   const sections=asset.baseRects.slice(1);
   for(const porch of sections)place('vestibule',porch.x-mid);
   const bays=Math.round(w/3.2),pitch=w/bays,floors=asset.id==='sa-house2'?2:asset.id==='sa-tower16'?16:asset.id==='sa-panel12'?12:asset.id==='sa-panel9'?9:5,storey=asset.id==='sa-house2'?3.1:2.8;
   for(let i=0;i<bays;i++){
    const x=(i+.5)*pitch-w/2;
    if(sections.some(q=>Math.abs(q.x-mid-x)<1.65))continue;
    if(asset.id.startsWith('sa-panel')||asset.id==='sa-tower16'){
     if(i%2===0&&random(i+110)<.76)place('cellar',x,.37);
    }
    if(random(i)<.36)place('geranium',x,1.55);
    if(random(i+40)<.42)place('condenser',x,3.99+storey*Math.floor(random(i+60)*Math.min(floors>6?floors-1:3,floors-1)));
   }
   if(asset.id.startsWith('sa-panel')||asset.id==='sa-tower16'){
    // The rear loggias in b_panel occupy every third bay starting at 1.
    const wall=asset.baseRects[0];
    for(const side of [-1,1])place('rainpipe',side*(w/2-.34),0,0,(.7+floors*storey)/14.7);
    if(wall.d>0)for(let i=1;i<bays;i+=3){
     if(random(140+i)>.28)continue;
     const level=1+Math.floor(random(180+i)*Math.min(floors-1,4));
     out.push({id:'blanket',x:mid+(i+.5)*pitch-w/2,y:.7+level*storey+1.025,
      z:wall.z+wall.d/2+1.24,turn:Math.PI,scale:1});
    }
   }
   break;
  }
  case 'sa-villa':
   place('mailbox',1.26,1.92);
   for(const x of [-4.5,4.5])place('geranium',x,1.42);
   if(random(8)<.6)place('condenser',-4.5,4.05);
   break;
  default: {
   const s=asset.houseSpec;
   if(!s)break;
   // Window openings use House.body's pitch and sill height. Keep fittings
   // off the utility service drops at the outer corners of the facade.
   const h=front.eave-s.plinth,sill=s.plinth+Math.min(.95,h*.3);
   const top=sill+Math.min(1.32,h*.48),pitch=w/(s.windows+1);
   const carved=s.family!==1&&pitch>1.83&&random(12)<.72;
   const log=s.family===2;
   for(let i=0;i<s.windows;i++){
    const x=pitch*(i+1)-w/2;
    if(carved)place('fretwork',x,top+.17,log?.065:0);
    if(random(i)<.51)place('geranium',x,sill-.04,log?.05:0);
   }
   break;
  }
 }
 return out;
}

// Landing index, rise and post centres (metres relative to the landing).
// Keep in sync with Block.porch in settlement-kit.py. Private houses keep their closed porches.
const porches={
 'sa-shop':[1,.5,[-3.3,3.3],1.45,.09],
 'sa-council':[1,.6,[-1.7,1.7],1.55,.25],
 'sa-school':[2,.6,[-4,-4/3,4/3,4],2.55,.25],
 'sa-clinic':[1,.6,[-2.5,2.5],2.45,.09],
 'sa-club':[3,.7,[-6.25,-3.75,-1.25,1.25,3.75,6.25],1.6,.45],
 'sa-villa':[1,.6,[-1.7,1.7],1.15,.25]
};
const panelPorch=[1,.7,[],0,0],floorCache=new WeakMap(),BLOCKS=['sa-panel5','sa-panel5s','sa-panel9','sa-panel12','sa-tower16','sa-brick5','sa-house2'];
export function landing(a,i){
 if(!a.rects)return null;
 if(BLOCKS.includes(a.assetId))return i>0?panelPorch:null;
 const p=porches[a.assetId];
 return p?.[0]===i?p:null;
}
export function localPoint(a,x,z){
 const dx=x-a.x,dz=z-a.z,c=Math.cos(a.angle),s=Math.sin(a.angle);
 return [c*dx-s*dz,s*dx+c*dz];
}
export function baseHeight(world,a){
 if(!floorCache.has(a)){
  const fp=KIT_FOOTPRINTS['sk-'+a.assetId];
  floorCache.set(a,footingHeights(world,a.x,a.z,fp.w,fp.d,a.angle,0).high-.07);
 }
 return floorCache.get(a);
}

// The mesh and pedestrian controller use the same treads, even after streaming
// a tile again. Stop at the road edge and outside fenced private yards.
const flights=new WeakMap();
export function approach(world,v,a,i){
 const p=landing(a,i);
 if(!p||a.assetId==='sa-villa')return null;
 if(!flights.has(a))flights.set(a,new Map());
 const cache=flights.get(a);
 if(cache.has(i))return cache.get(i);
 const [cx,cz,w,d]=a.rects[i],c=Math.cos(a.angle),s=Math.sin(a.angle);
 const point=(t,x=0)=>({x:a.x+c*(cx+x)+s*(cz-d/2-t),z:a.z-s*(cx+x)+c*(cz-d/2-t)});
 const width=Math.min(3.6,w*.8),run=.29,base=baseHeight(world,a);
 const first=base+p[1]/Math.round(p[1]/.16);
 let result=null;
 for(let count=1;count<=17;count++){
  const end=point(count*run);
  if([-width/2,0,width/2].some(dx=>{
   const edge=point(count*run,dx);
   return villageMask(v,edge.x,edge.z).lane>.85;
  }))break;
  const gap=first-nearGroundHeight(world,end.x,end.z);
  if(count===1&&gap<.26)break;
  const rise=gap/(count+1);
  if(rise<=.22){
   result={count,rise,run,point,width,top:first-rise};
   break;
  }
 }
 cache.set(i,result);
 return result;
}
