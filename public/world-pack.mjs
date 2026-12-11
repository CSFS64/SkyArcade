// Fictional scenery package schema and deterministic, shared landscape functions.
// Coordinates are local metres, not geographic coordinates.
import {height as islandHeight,shade as islandShade} from './terrain.mjs';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=t=>t*t*(3-2*t);
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
export const idOK=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(s);
const hash=(x,z,s)=>{let n=Math.imul(x,374761393)^Math.imul(z,668265263)^Math.imul(s,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
const noise=(x,z,s)=>{let i=Math.floor(x),j=Math.floor(z),a=smooth(x-i),b=smooth(z-j);return (hash(i,j,s)*(1-a)+hash(i+1,j,s)*a)*(1-b)+(hash(i,j+1,s)*(1-a)+hash(i+1,j+1,s)*a)*b;};
export function validatePack(p){
 if(!p||!idOK(p.id)||typeof p.name!=='string'||p.name.length>100||!int(p.version,1,1e9)||!int(p.seed,-2147483648,2147483647)||!['legacy-island-v1','fictional-rolling-v1'].includes(p.generator)||!int(p.tileSize,500,4000))throw Error('Invalid world manifest');
 if(p.relief!==undefined&&!['rolling','uplands','gentle','countryside'].includes(p.relief))throw Error('Invalid relief profile');
 if(p.generator==='legacy-island-v1'&&p.relief!==undefined&&p.relief!=='rolling')throw Error('Legacy island relief is fixed');
 const b=p.bounds;if(!b||!['minX','maxX','minZ','maxZ'].every(k=>int(b[k],-250,250))||b.minX>b.maxX||b.minZ>b.maxZ)throw Error('Invalid tile bounds');
 if(!p.spawn||!['x','y','z'].every(k=>Number.isFinite(p.spawn[k]))||p.spawn.y<350||p.spawn.y>1200||!contains(p,p.spawn.x,p.spawn.z))throw Error('Invalid spawn');
 if(!Array.isArray(p.edits)||p.edits.length>256)throw Error('Invalid terrain edits');
 for(const e of p.edits)if(!['x','z','radius','delta'].every(k=>Number.isFinite(e[k]))||e.radius<50||e.radius>20000||Math.abs(e.delta)>250)throw Error('Invalid terrain edit');
 if(!p.tiles||typeof p.tiles!=='object'||Array.isArray(p.tiles))throw Error('Invalid tile overrides');
 for(const [k,v] of Object.entries(p.tiles)){const [x,z]=k.split(',').map(Number);if(k!==`${x},${z}`||!hasTile(p,x,z)||!v||Object.keys(v).some(k=>!['albedo','vegetation'].includes(k))||Object.values(v).some(s=>typeof s!=='string'||!/^tiles\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(s)))throw Error('Invalid tile override '+k);}
 if(p.generator==='legacy-island-v1'&&(p.edits.length||Object.keys(p.tiles).length))throw Error('Legacy island is read-only; use a rolling map package');
 return p;
}
export function hasTile(p,x,z){const b=p.bounds;return Number.isInteger(x)&&Number.isInteger(z)&&x>=b.minX&&x<=b.maxX&&z>=b.minZ&&z<=b.maxZ;}
export function contains(p,x,z){if(!Number.isFinite(x)||!Number.isFinite(z))return false;if(p.generator==='legacy-island-v1')return Math.abs(x)<=4600&&Math.abs(z)<=4600;const s=p.tileSize,b=p.bounds;return x>=b.minX*s&&x<(b.maxX+1)*s&&z>=b.minZ*s&&z<(b.maxZ+1)*s;}
export function tileAt(p,x,z){return {x:Math.floor(x/p.tileSize),z:Math.floor(z/p.tileSize)};}
export function dimensions(p){return {width:(p.bounds.maxX-p.bounds.minX+1)*p.tileSize,depth:(p.bounds.maxZ-p.bounds.minZ+1)*p.tileSize};}
export function elevation(p,x,z){if(p.generator==='legacy-island-v1')return islandHeight(x,z,p.seed);const s=p.seed;let h=30+125*noise(x/6200,z/6200,s)**2+48*noise(x/1500,z/1500,s+1)+12*noise(x/300,z/300,s+2);const river=z-1050*Math.sin(x/3600)-700*Math.sin(x/1250);
 if(p.relief==='countryside'){
  const a=noise(x/2300,z/2300,s),b=noise(x/780,z/780,s+1),c=noise(x/240,z/240,s+2),ridge=noise(x/4700,z/4700,s+61);
  const hills=22+150*a*a+66*b+19*c+75*ridge*ridge;
  const d=Math.abs(river),bank=smooth(clamp(d/180,0,1)),valley=smooth(clamp((d-110)/2900,0,1));
  h=-5+8*bank+(hills-3)*valley;
 }else if(p.relief==='gentle'){
  // Continuous island-style undulation without the old island's radial mask.
  // The low river corridor is broad and graded rather than cut through hills.
  const a=noise(x/1700,z/1700,s),b=noise(x/650,z/650,s+1),c=noise(x/210,z/210,s+2);
  const hills=18+112*a*a+55*b+13*c;
  const d=Math.abs(river),bank=smooth(clamp(d/180,0,1)),valley=smooth(clamp((d-110)/2100,0,1));
  h=-5+8*bank+(hills-3)*valley;
 }else if(p.relief==='uplands'){
  // Fictional temperate uplands: broad ridges, secondary hills and subtle
  // local relief, evaluated in continuous world space at every LOD.
  const warpX=x+950*(noise(x/5800,z/5800,s+51)-.5),warpZ=z+950*(noise(x/5800,z/5800,s+52)-.5);
  const broad=noise(warpX/8500,warpZ/8500,s+53),ridge=1-Math.abs(2*noise(warpX/3400,warpZ/3400,s+54)-1);
  const upland=smooth(clamp((broad-.27)/.53,0,1));
  h=48+280*upland+105*ridge*ridge*upland+65*noise(warpX/1250,warpZ/1250,s+55)+22*noise(x/380,z/380,s+56)+5*noise(x/115,z/115,s+57);
  // A gently graded valley rather than a narrow trench; water stays at y=0.
  const valley=Math.exp(-((river/690)**2));h=h*(1-valley)-9*valley;
 }else{const valley=Math.exp(-((river/390)**2));h=h*(1-valley)-8*valley;}for(const e of p.edits){const t=clamp(1-Math.hypot(x-e.x,z-e.z)/e.radius,0,1);h+=e.delta*smooth(t);}return clamp(h,-80,1050);}
export function vegetation(p,x,z){const h=elevation(p,x,z);if(h<8)return 0;const a=noise(x/850,z/850,p.seed+30),b=noise(x/250,z/250,p.seed+31);return smooth(clamp((a*.75+b*.25-.53)/.22,0,1));}
export function colorAt(p,x,z){const h=elevation(p,x,z);if(p.generator==='legacy-island-v1')return islandShade(x,z,h,p.seed);const f=vegetation(p,x,z),a=noise(x/420,z/420,p.seed+10),b=noise(x/38,z/38,p.seed+11);if(h<3)return [.35,.38,.28];const field=[.23+a*.17+b*.035,.29+a*.11+b*.03,.12+a*.12];return field.map((c,i)=>c*(1-f)+[.095,.19,.085][i]*f);}
// Detail bands. Fixed world-coordinate grid means expanding bounds does not move existing tiles.
export function visibleTiles(p,x,z){const t=tileAt(p,x,z),out=[];for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++){const tx=t.x+dx,tz=t.z+dz,d=Math.max(Math.abs(dx),Math.abs(dz));if(hasTile(p,tx,tz))out.push({x:tx,z:tz,lod:d<=1?0:d<=2?1:2});}return out.sort((a,b)=>Math.max(Math.abs(a.x-t.x),Math.abs(a.z-t.z))-Math.max(Math.abs(b.x-t.x),Math.abs(b.z-t.z)));}
export function tileURL(p,x,z,kind){const file=p.tiles[`${x},${z}`]?.[kind];return file?`/world-assets/${p.id}/${file}`:null;}
// Tile vertices use world-coordinate sampling; common samples have identical normals.
// Skirts are added in the renderer to cover the edge of unlike LODs.
export function tileMesh(p,tx,tz,lod){
 const n=(['uplands','gentle','countryside'].includes(p.relief)?[96,48,24]:[64,32,16])[lod],s=p.tileSize,positions=[],normals=[],colors=[],uv=[],indices=[];if(!n||!hasTile(p,tx,tz))throw Error('Unknown tile/LOD');
 for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
  const x=tx*s+i*s/n,z=tz*s+j*s/n,y=elevation(p,x,z),nx=elevation(p,x-2,z)-elevation(p,x+2,z),nz=elevation(p,x,z-2)-elevation(p,x,z+2),l=Math.hypot(nx,4,nz);
  positions.push(x-tx*s,y,z-tz*s);normals.push(nx/l,4/l,nz/l);colors.push(...colorAt(p,x,z));uv.push(i/n,1-j/n);
 }
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+n+1;indices.push(a,b,a+1,a+1,b,b+1);}
 // vertical skirts below the edges; top vertices exactly retain the shared surface.
 const edges=[Array.from({length:n+1},(_,i)=>i),Array.from({length:n+1},(_,i)=>i*(n+1)+n),Array.from({length:n+1},(_,i)=>n*(n+1)+n-i),Array.from({length:n+1},(_,i)=>(n-i)*(n+1))];
 for(const edge of edges){const base=positions.length/3;for(const i of edge){positions.push(positions[i*3],positions[i*3+1]-80,positions[i*3+2]);normals.push(...normals.slice(i*3,i*3+3));colors.push(...colors.slice(i*3,i*3+3));uv.push(...uv.slice(i*2,i*2+2));}for(let k=0;k<n;k++)indices.push(edge[k],edge[k+1],base+k,edge[k+1],base+k+1,base+k);}
 return {n,positions,normals,colors,uv,indices};
}
