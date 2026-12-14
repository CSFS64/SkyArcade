// Ground patches of street life per near tile (walking view): [x,z,w,d,yaw,round] × n, set by the
// countryside decoration and read by the walking grass, which keeps off paving and thins out under trees.
export const GROUND_AREAS=new Map();
export const GROUND_AREAS_VERSION={value:0};
export function setGroundAreas(key,list){if(list)GROUND_AREAS.set(key,list);else GROUND_AREAS.delete(key);GROUND_AREAS_VERSION.value++;}
// 0 outside every patch, 1 on paving (hard patches, shrunk a little for the broken edge), .6 under trees.
export function groundCover(x,z,list){
 let c=0;
 for(let i=0;i<list.length;i+=6){
  const dx=x-list[i],dz=z-list[i+1],r=Math.max(list[i+2],list[i+3])/2+.5;if(Math.abs(dx)>r||Math.abs(dz)>r)continue;
  if(list[i+5]){if(dx*dx+dz*dz<(list[i+2]/2)**2)c=Math.max(c,.6);continue;}
  const co=Math.cos(list[i+4]),s=Math.sin(list[i+4]),lx=dx*co-dz*s,lz=dx*s+dz*co;
  if(Math.abs(lx)<list[i+2]/2-.25&&Math.abs(lz)<list[i+3]/2-.25)return 1;
 }
 return c;
}
