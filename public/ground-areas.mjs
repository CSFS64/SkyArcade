// Ground patches of street life per near tile (walking view): [x,z,w,d,yaw,kind] × n, set by the
// countryside decoration and read by the walking grass, which keeps off paving and thins out under trees.
export const GROUND_AREAS=new Map();
export const GROUND_AREAS_VERSION={value:0};
export function setGroundAreas(key,list){if(list)GROUND_AREAS.set(key,list);else GROUND_AREAS.delete(key);GROUND_AREAS_VERSION.value++;}
// Kind 0 is rectangular, 1 is litter, 2 is round compacted soil.
// Return 0 outside, 1 on hard surfaces and up to .6 under trees.
export function groundCover(x,z,list){
 let c=0;
 for(let i=0;i<list.length;i+=6){
  const dx=x-list[i],dz=z-list[i+1],r=(list[i+2]+list[i+3])/2+.5;if(Math.abs(dx)>r||Math.abs(dz)>r)continue;
  if(list[i+5]){
   const radius=Math.min(list[i+2],list[i+3])*.5;
   if(dx*dx+dz*dz>=radius*radius)continue;
   if(list[i+5]===2)return 1;
   // Thin grass gradually under a tree, allowing later hard exclusions to win.
   const u=Math.max(0,(Math.hypot(dx,dz)/radius-.26)/.74);
   c=Math.max(c,.6*(1-u*u*(3-2*u)));
   continue;
  }
  const co=Math.cos(list[i+4]),s=Math.sin(list[i+4]),lx=dx*co-dz*s,lz=dx*s+dz*co;
  if(Math.abs(lx)<list[i+2]/2-.06&&Math.abs(lz)<list[i+3]/2-.06)return 1;
 }
 return c;
}
