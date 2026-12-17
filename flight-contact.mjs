// Continuous box vs triangle test. All calculations take place in aircraft
// coordinates. Translate the triangle by -travel instead of moving each cell.
import {readFileSync} from 'node:fs';
import {Vector3,Quaternion,Matrix4,Box3,Triangle,Ray} from 'three';

const bytes=readFileSync(new URL('./public/assets/models/aircraft/aircraft.glb',import.meta.url));
const {cells,rotor}=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12))).extras;
// A spinning propeller covers a disc. Slice the disc so its corners are empty.
const [rx,ry,rz,r,h]=rotor;
for(let i=-10;i<10;i++){
 const a=i*r/10,b=(i+1)*r/10,d=Math.sqrt(r*r-Math.min(a*a,b*b));
 cells.push([rx+a,ry-d,rz-h,rx+b,ry+d,rz+h]);
}
function hierarchy(list){
 const box=new Box3();
 for(const b of list)box.union(b);
 const mid=box.getCenter(new Vector3()),half=box.getSize(new Vector3()).multiplyScalar(.5);
 if(list.length===1)return {box,mid,half};
 const axis=half.x>half.z&&half.x>half.y?'x':half.z>half.y?'z':'y';
 list.sort((a,b)=>a.min[axis]+a.max[axis]-b.min[axis]-b.max[axis]);
 const n=list.length>>1;
 return {box,mid,half,left:hierarchy(list.slice(0,n)),right:hierarchy(list.slice(n))};
}
const body=hierarchy(cells.map(b=>new Box3(new Vector3(...b),new Vector3(...b.slice(3))).expandByScalar(.002)));
export const aircraftBounds=body.box.clone();
const xyz=p=>new Vector3(p.x,p.y,p.z);
const rotation=p=>new Quaternion(p.qx,p.qy,p.qz,p.qw).normalize();
export function between(a,b,t){
 const v=xyz(a).lerp(xyz(b),t),q=rotation(a).slerp(rotation(b),t);
 return {...b,x:v.x,y:v.y,z:v.z,qx:q.x,qy:q.y,qz:q.z,qw:q.w};
}
const unit=[new Vector3(1,0,0),new Vector3(0,1,0),new Vector3(0,0,1)];
// Separating axes of an AABB and a triangle. Intersect their overlap *times*
// to retain the first hit even when both endpoint poses are clear.
function intersect(cell,a,b,c,delta,limit,pad){
 let enter=0,leave=limit;
 const {mid,half}=cell;
 function test(x,y,z){
  const pa=x*a.x+y*a.y+z*a.z,pb=x*b.x+y*b.y+z*b.z,pc=x*c.x+y*c.y+z*c.z;
  const center=x*mid.x+y*mid.y+z*mid.z;
  const extent=Math.abs(x)*(half.x+pad)+Math.abs(y)*(half.y+pad)+Math.abs(z)*(half.z+pad);
  const lo=center-extent-Math.max(pa,pb,pc),hi=center+extent-Math.min(pa,pb,pc);
  const speed=x*delta.x+y*delta.y+z*delta.z;
  if(Math.abs(speed)<1e-12)return lo<=1e-10&&hi>=-1e-10;
  enter=Math.max(enter,(speed>0?lo:hi)/speed);
  leave=Math.min(leave,(speed>0?hi:lo)/speed);
  return enter<=leave;
 }
 if(!test(1,0,0)||!test(0,1,0)||!test(0,0,1))return Infinity;
 const ab=edgeA.subVectors(b,a),ac=edgeB.subVectors(c,a),bc=edgeC.subVectors(c,b);
 axis.crossVectors(ab,ac);
 if(!test(axis.x,axis.y,axis.z))return Infinity;
 for(const edge of [ab,ac,bc])for(const v of unit){
  axis.crossVectors(edge,v);
  if(!test(axis.x,axis.y,axis.z))return Infinity;
 }
 if(!cell.left)return enter;
 const left=intersect(cell.left,a,b,c,delta,leave,pad);
 return Math.min(left,intersect(cell.right,a,b,c,delta,Math.min(left,leave),pad));
}
const edgeA=new Vector3(),edgeB=new Vector3(),edgeC=new Vector3(),axis=new Vector3();
export function flightSweep(from,to){
 const start=xyz(from),end=xyz(to),qa=rotation(from),qb=rotation(to);
 const bounds=new Box3().setFromPoints([start,end]).expandByScalar(3.35);
 let first=Infinity,kind=null,detail=null;
 function mesh(type,triangles,matrix=new Matrix4(),motion=new Vector3(),turn=0,building=null){
  // Split banks/turns into short arcs. The conservative angular allowance
  // covers the difference between the swept arc and its midpoint orientation.
  const angle=qa.angleTo(qb);
  const count=Math.max(1,Math.ceil((angle+Math.abs(turn))/.012));
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  const pad=(angle*3.3+Math.abs(turn)*7)/(2*count);
  for(let i=0;i<count&&i/count<first;i++){
   const mid=(i+.5)/count,inv=qa.clone().slerp(qb,mid).invert();
   const base=start.clone().lerp(end,i/count).addScaledVector(motion,-i/count);
   const relative=matrix.clone();
   if(turn){
    const origin=new Vector3().setFromMatrixPosition(matrix);
    relative.premultiply(new Matrix4().makeRotationY(turn*mid)).setPosition(origin);
   }
   relative.elements[12]-=base.x;relative.elements[13]-=base.y;relative.elements[14]-=base.z;
   relative.premultiply(new Matrix4().makeRotationFromQuaternion(inv));
   const delta=start.clone().sub(end).add(motion).multiplyScalar(1/count).applyQuaternion(inv);
   const query=body.box.clone().union(body.box.clone().translate(delta.clone().negate())).expandByScalar(pad);
   const local=query.clone().applyMatrix4(relative.clone().invert());
   // Reject groups before transforming individual triangles.
   for(const batch of triangles){
    if(!local.intersectsBox(batch.box))continue;
    const p=batch.positions;
    for(let j=0;j<p.length;j+=9){
     a.fromArray(p,j).applyMatrix4(relative);b.fromArray(p,j+3).applyMatrix4(relative);c.fromArray(p,j+6).applyMatrix4(relative);
     const t=intersect(body,a,b,c,delta,Math.min(1,first*count-i),pad);
     if(t!==Infinity&&(i+t)/count<first){first=(i+t)/count;kind=type;detail=null;if(building){
      const tri=[0,3,6].map(k=>new Vector3().fromArray(p,j+k).applyMatrix4(matrix));
      const center=start.clone().lerp(end,first);
      detail={building,point:new Triangle(...tri).closestPointToPoint(center,new Vector3()).toArray()};
     }if(!first)return;}
    }
   }
  }
 }
 return {bounds,mesh,hit:()=>kind?{kind,time:first,state:between(from,to,first),...detail}:null};
}
// Point selection for the existing visitor preview mode. Its previous
// aircraft-volume sweep could pick a wall several metres off the reticle.
export function sceneryRay(from,to){
 const start=xyz(from),end=xyz(to),delta=end.clone().sub(start),range=delta.length();
 const bounds=new Box3().setFromPoints([start,end]).expandByScalar(.02);
 const ray=new Ray(start,delta.normalize()),inverse=new Matrix4(),a=new Vector3(),b=new Vector3(),c=new Vector3(),p=new Vector3();
 let hit=null,best=range+1e-6;
 function mesh(kind,batches,matrix=new Matrix4(),motion=null,turn=0,building=null){
  const local=bounds.clone().applyMatrix4(inverse.copy(matrix).invert());
  for(const batch of batches){
   if(!local.intersectsBox(batch.box))continue;
   const ps=batch.positions;
   for(let i=0;i<ps.length;i+=9){
    a.fromArray(ps,i).applyMatrix4(matrix);b.fromArray(ps,i+3).applyMatrix4(matrix);c.fromArray(ps,i+6).applyMatrix4(matrix);
    if(!ray.intersectTriangle(a,b,c,false,p))continue;
    const distance=start.distanceTo(p);
    if(distance<best){best=distance;hit={kind,time:distance/range,state:{...to,x:p.x,y:p.y,z:p.z},point:p.toArray(),building};}
   }
  }
 }
 return {bounds,mesh,hit:()=>hit};
}
export function batches(positions,size=64){
 const groups=[];
 for(let i=0;i<positions.length;i+=9*size){
  const data=positions.subarray(i,i+9*size);
  groups.push({positions:data,box:new Box3().setFromArray(data)});
 }
 return groups;
}
