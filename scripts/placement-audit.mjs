// Checks settlement detail for overlaps: every pair of registered ground claims that must not touch
// (house over a fence, car in a tree, pole in a gateway...). Used by tests/placement-audit.test.mjs.
//   node scripts/placement-audit.mjs [tiles radius] [--verbose]
import {readFileSync} from 'node:fs';
import {villageForTile} from '../public/countryside-layout.mjs';
import {villageLife} from '../public/village-life.mjs';
import {overlaps,grow,rect} from '../public/placement.mjs';

// Which kinds may not overlap which (symmetric). Pavement may carry poles, benches and the bus shelter;
// a car may stand in its own lot's gateway (on the driveway).
const FORBID={
 building:['road','building','trunk','fence','gateway','pole','pipe','pavement','prop','car','fixture','well'],
 car:['road','trunk','fence','pole','pipe','pavement','prop','car','fixture','well','gateway'],
 prop:['road','trunk','fence','pole','pipe','prop','fixture','well','gateway'],
 well:['road','trunk','fence','pole','pipe','fixture','well','gateway'],
 fixture:['road','trunk','fence','pole','pipe','fixture','gateway'],
 pole:['road','trunk','fence','gateway','pole'],
 pipe:['road','trunk','gateway','pole'],
 fence:['road','trunk'],
 trunk:['road','pavement'],
 drive:['fence','fixture'],          // paving may run under buildings and round poles and trees
};
export function auditVillage(world,v){
 const life=villageLife(world,v,{audit:true}),claims=life.claims,bad=[];
 const shrink=s=>grow(s,-.04);
 for(let i=0;i<claims.length;i++)for(let j=i+1;j<claims.length;j++){
  const a=claims[i],b=claims[j];
  const forbidden=FORBID[a.kind]?.includes(b.kind)||FORBID[b.kind]?.includes(a.kind);if(!forbidden)continue;
  if(a.kind==='building'&&b.kind==='building'&&a.tag===b.tag)continue;            // parts of one building
  if(a.tag&&a.tag===b.tag&&(a.kind==='car'||b.kind==='car'))continue;             // driveway car in its gateway
  if(Math.abs(a.shape.x-b.shape.x)>80||Math.abs(a.shape.z-b.shape.z)>80)continue;
  if(overlaps(shrink(a.shape),shrink(b.shape)))bad.push({a:a.kind,b:b.kind,x:Math.round((a.shape.x+b.shape.x)/2),z:Math.round((a.shape.z+b.shape.z)/2)});
 }
 // Eaves of neighbouring buildings must not touch either.
 const H=v.homes;for(let i=0;i<H.length;i++)for(let j=i+1;j<H.length;j++){
  const a=H[i],b=H[j];if(Math.hypot(a.x-b.x,a.z-b.z)>90)continue;
  if(overlaps(rect(a.x,a.z,(a.mbw??a.w)-.1,(a.mbd??a.d)-.1,a.angle),rect(b.x,b.z,(b.mbw??b.w)-.1,(b.mbd??b.d)-.1,b.angle)))bad.push({a:'eaves',b:'eaves',x:Math.round(a.x),z:Math.round(a.z)});
 }
 return {bad,claims:claims.length,props:life.props.length};
}
if(import.meta.url===`file://${process.argv[1]}`){
 const world=JSON.parse(readFileSync(new URL('../worlds/temperate-plains/manifest.json',import.meta.url),'utf8'));
 const R=Number(process.argv[2]||6),verbose=process.argv.includes('--verbose'),pairs=new Map();let villages=0,claims=0,total=0;
 for(let tz=-R;tz<=R;tz++)for(let tx=-R;tx<=R;tx++){const v=villageForTile(world,tx,tz);if(!v)continue;villages++;
  const r=auditVillage(world,v);claims+=r.claims;total+=r.bad.length;
  for(const b of r.bad){const k=[b.a,b.b].sort().join(' × ');pairs.set(k,(pairs.get(k)||0)+1);if(verbose)console.log(v.type,tx,tz,k,b.x,b.z);}}
 console.log(villages,'settlements,',claims,'claims,',total,'overlaps');
 for(const [k,n] of [...pairs].sort((a,b)=>b[1]-a[1]))console.log(' ',String(n).padStart(5),k);
}
