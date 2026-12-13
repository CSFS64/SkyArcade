import {contains,elevation,vegetation} from './world-pack.mjs';
import {villageForTile,scenicRoadPaths} from './countryside-layout.mjs';
export function mapBounds(w){if(w.generator==='legacy-island-v1')return {minX:-4600,maxX:4600,minZ:-4600,maxZ:4600};const s=w.tileSize,b=w.bounds;return {minX:b.minX*s,maxX:(b.maxX+1)*s,minZ:b.minZ*s,maxZ:(b.maxZ+1)*s};}
export function mapWorld(b,x,y,width,height){return {x:b.minX+x/width*(b.maxX-b.minX),z:b.minZ+y/height*(b.maxZ-b.minZ)};}
export function routeLength(points){let n=0;for(let i=1;i<points.length;i++)n+=Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z);return n;}
export function validDraft(w,points){return Array.isArray(points)&&points.length<=128&&points.every(p=>p&&contains(w,p.x,p.z));}
export function mapColor(w,x,z){const h=elevation(w,x,z),f=vegetation(w,x,z);if(h<=1)return [65,105,126];const d=Math.max(0,Math.min(1,(h-30)/220));return [Math.round((147-38*d)*(1-f)+65*f),Math.round((164-24*d)*(1-f)+105*f),Math.round((111-10*d)*(1-f)+77*f)];}
export function mapTile(w,tx,tz){
 const v=villageForTile(w,tx,tz),roads=scenicRoadPaths(w,tx,tz).map(r=>r.points);
 if(!v)return {tx,tz,roads,buildings:[],site:null};
 for(const row of v.rows){const points=[];for(let u=row.start;u<row.end;u+=12)points.push(v.point(u,v.rowAt(row,u)));points.push(v.point(row.end,v.rowAt(row,row.end)));roads.push(points);}
 for(const c of v.crossSpans)roads.push([v.point(c.u,c.lo),v.point(c.u,c.hi)]);
 return {tx,tz,roads,site:{x:v.x,z:v.z,type:v.type,homes:v.homes.length},buildings:v.homes.map(h=>({x:h.x,z:h.z,w:h.w,d:h.d,angle:h.angle}))};
}
