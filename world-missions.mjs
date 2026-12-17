import {randomUUID,randomInt} from 'node:crypto';
import {contains} from './public/world-pack.mjs';
import {settlementCatalog} from './public/settlement-names.mjs';

// Fictional buildings only supply a recognizable map position. Check-in is still
// the existing non-contact waypoint rule and uses neither roof height nor collision data.
export const BANDS=Object.freeze([[2000,3000],[4000,8000],[9000,13000],[13001,16000]].map(Object.freeze));
const RANGE=16000,MARGIN=200,SPACING=850,RECENT_MS=60*60_000,SHOW_CLAIM_MS=45_000,SHOW_REFRESH_MS=25_000;
export const DEFAULT_RULES=Object.freeze({
 nearbyCount:4,maxActive:64,refreshSeconds:12,lifetimeMinutes:24,orphanSeconds:90,
 points:100,radius:60,minAgl:20,maxAgl:250,
});
export function normalizeMissionRules(value={}){
 const n=(key,min,max)=>Number.isFinite(value?.[key])?Math.min(max,Math.max(min,Math.round(value[key]))):DEFAULT_RULES[key];
 const nearbyCount=n('nearbyCount',1,8);
 return {...DEFAULT_RULES,nearbyCount,maxActive:Math.max(nearbyCount,n('maxActive',1,256)),
  refreshSeconds:n('refreshSeconds',5,120),lifetimeMinutes:n('lifetimeMinutes',8,90),orphanSeconds:n('orphanSeconds',30,600)};
}
const d2=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2;
const placed=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
const bandOf=d=>d<=3000?0:d<=8000?1:d<=13000?2:3;
const eligible=(pilot,p)=>d2(pilot,p)<=RANGE**2&&d2(pilot.origin,p)<=RANGE**2;
const viable=(world,p)=>placed(p)&&contains(world,p.x-MARGIN,p.z-MARGIN)&&contains(world,p.x+MARGIN,p.z+MARGIN);
export function reached(p,t,rules=DEFAULT_RULES){
 return !!p&&[p.x,p.y,p.z,t.x,t.z,t.ground,t.height].every(Number.isFinite)&&d2(p,t)<=rules.radius**2&&p.y-t.ground>=Math.max(rules.minAgl,t.height+5)&&p.y-t.ground<=rules.maxAgl;
}

export function makeMissions({db,world,elevation,accounts,readPilots=()=>[],now=Date.now,rules=DEFAULT_RULES,random=randomInt}){
 rules=normalizeMissionRules(rules);
 const landmarks=[],sites=settlementCatalog(world,landmarks);
 const usable=p=>placed(p)&&placed(p.origin)&&contains(world,p.x,p.z)&&contains(world,p.origin.x,p.origin.z);
 const tileSize=world.tileSize,cell=n=>Math.floor(n/tileSize),key=(x,z)=>x+','+z;
 const mapLandmarks=new Map(),landmarksByTile=new Map();
 for(const {buildingId,x,z} of landmarks){
  const p={building_id:buildingId,x,z};if(!viable(world,p))continue;
  const k=key(cell(x),cell(z));let list=landmarksByTile.get(k);
  if(!list)landmarksByTile.set(k,list=[]);
  list.push(p);mapLandmarks.set(buildingId,p);
 }
 // Retain old history and leaderboard points, but do not keep offering an old
 // free-floating check-in after upgrading to building landmarks.
 db.exec(`CREATE TABLE IF NOT EXISTS mission_scores(player_id TEXT PRIMARY KEY,points INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS scenic_checkins(id TEXT PRIMARY KEY,revision TEXT NOT NULL,x REAL NOT NULL,z REAL NOT NULL,ground REAL NOT NULL,
  created INTEGER NOT NULL,expires INTEGER NOT NULL,points INTEGER NOT NULL,winner TEXT,won_at INTEGER,retired INTEGER,building_id TEXT);
 CREATE INDEX IF NOT EXISTS scenic_checkins_time ON scenic_checkins(revision,created);
 CREATE INDEX IF NOT EXISTS scenic_checkins_expiry ON scenic_checkins(revision,expires);`);
 if(!db.prepare('PRAGMA table_info(scenic_checkins)').all().some(col=>col.name==='building_id'))
  db.exec('ALTER TABLE scenic_checkins ADD COLUMN building_id TEXT');
 db.exec('CREATE INDEX IF NOT EXISTS scenic_checkins_building ON scenic_checkins(revision,building_id,expires);');
 const load=db.prepare(`SELECT w.*,a.username AS winner_name FROM scenic_checkins w LEFT JOIN accounts a ON a.player_id=w.winner
  WHERE w.revision=? AND w.expires>? AND w.retired IS NULL AND w.building_id IS NOT NULL AND (w.winner IS NULL OR w.won_at>=?) ORDER BY w.created DESC LIMIT 1024`);
 const recent=db.prepare('SELECT x,z FROM scenic_checkins WHERE revision=? AND building_id IS NOT NULL AND created>=? ORDER BY created DESC LIMIT 4096');
 const insert=db.prepare(`INSERT INTO scenic_checkins(id,revision,x,z,ground,created,expires,points,building_id)
  SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (
   SELECT 1 FROM scenic_checkins WHERE revision=? AND building_id=? AND expires>? AND winner IS NULL AND retired IS NULL
  )`);
 const retire=db.prepare('UPDATE scenic_checkins SET retired=? WHERE id=? AND winner IS NULL AND retired IS NULL');
 const claim=db.prepare('UPDATE scenic_checkins SET winner=?,won_at=? WHERE id=? AND winner IS NULL AND retired IS NULL AND expires>?');
 const score=db.prepare('INSERT INTO mission_scores VALUES(?,?) ON CONFLICT(player_id) DO UPDATE SET points=points+excluded.points');
 const started=now(),points=new Map();
 db.prepare('UPDATE scenic_checkins SET retired=? WHERE revision=? AND building_id IS NULL AND expires>? AND winner IS NULL AND retired IS NULL').run(started,world.revision,started);
 for(const p of load.all(world.revision,started,started-SHOW_CLAIM_MS)){
  const landmark=mapLandmarks.get(p.building_id);
  if(!landmark||landmark.x!==p.x||landmark.z!==p.z){if(!p.winner)retire.run(started,p.id);continue;}
  points.set(p.id,{...p,height:0,relevant:started});
 }
 const considered=new Map(),refreshes=new Map();
 let nextRefresh=-Infinity,turn=0,bandTurn=0;
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
 function addRecent(points){
  const cells=new Map(),cell=v=>Math.floor(v/SPACING),key=(x,z)=>x+','+z;
  const add=p=>{const k=key(cell(p.x),cell(p.z));let list=cells.get(k);if(!list)cells.set(k,list=[]);list.push(p);};
  points.forEach(add);
  return {add,near(p){
   const x=cell(p.x),z=cell(p.z);
   for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
    if(cells.get(key(x+dx,z+dz))?.some(v=>d2(p,v)<SPACING**2))return true;
   }
   return false;
  }};
 }
 function candidatesNear(pilot){
  const buckets=[[],[],[],[]],origin=pilot.origin;
  const minX=cell(Math.max(pilot.x,origin.x)-RANGE),maxX=cell(Math.min(pilot.x,origin.x)+RANGE);
  const minZ=cell(Math.max(pilot.z,origin.z)-RANGE),maxZ=cell(Math.min(pilot.z,origin.z)+RANGE);
  for(let z=minZ;z<=maxZ;z++)for(let x=minX;x<=maxX;x++){
   for(const p of landmarksByTile.get(key(x,z))??[]){
    if(d2(origin,p)>RANGE**2)continue;
    const gap=d2(pilot,p),band=BANDS.findIndex(([min,max])=>gap>=min**2&&gap<=max**2);
    if(band>=0)buckets[band].push(p);
   }
  }
  return buckets;
 }
 function pick(buckets,order,spatial,occupied){
  for(const band of order){
   const candidates=buckets[band];
   while(candidates.length){
    const i=random(candidates.length),p=candidates[i];
    candidates[i]=candidates.at(-1);candidates.pop();
    if(occupied.has(p.building_id)||spatial.near(p))continue;
    const ground=elevation(p.x,p.z);if(Number.isFinite(ground))return {...p,ground};
   }
  }
  return null;
 }
 function tick(t=now()){
  if(t<nextRefresh)return;
  nextRefresh=t+rules.refreshSeconds*1000;
  for(const [id,p] of points)if(p.expires<=t||(p.winner&&p.won_at<t-SHOW_CLAIM_MS))points.delete(id);
  const pilots=readPilots().filter(p=>typeof p?.id==='string'&&usable(p));
  const present=new Set(pilots.map(p=>p.id));
  for(const id of considered.keys())if(!present.has(id))considered.delete(id);
  for(const [id,v] of refreshes)if(!present.has(id)||t-v.at>SHOW_REFRESH_MS)refreshes.delete(id);
  if(!pilots.length)return;
  let active=[...points.values()].filter(p=>!p.winner);
  const board=pilots.map(p=>({p,count:0,bands:[0,0,0,0]}));
  // A nearly expired point doesn't count as an option for a new trip. It remains claimable until its own deadline.
  const fresh=p=>p.expires-t>Math.min(6*60_000,rules.lifetimeMinutes*60_000/3);
  const credit=(b,p)=>{
   if(!eligible(b.p,p))return false;
   if(fresh(p)){b.count++;b.bands[bandOf(Math.sqrt(d2(b.p,p)))]++;}
   return true;
  };
  for(const p of active){
   let relevant=false;
   for(const b of board)if(credit(b,p))relevant=true;
   if(relevant)p.relevant=t;
   else if(t-p.relevant>=rules.orphanSeconds*1000){retire.run(t,p.id);points.delete(p.id);}
  }
  active=active.filter(p=>points.has(p.id));
  const desiredBands=Math.min(rules.nearbyCount,BANDS.length);
  const needs=b=>b.count<rules.nearbyCount||
   (b.count<rules.nearbyCount+2&&b.bands.filter(Boolean).length<desiredBands);
  let budget=Math.min(16,rules.maxActive-active.length);
  if(budget<=0||!board.some(needs))return;
  const spatial=addRecent([...recent.all(world.revision,t-RECENT_MS),...active]),occupied=new Set(active.map(p=>p.building_id));
  // Persist a complete batch together. No one can claim or see it until it exists in the database.
  const issued=[],failed=new Set();
  for(let tries=0;tries<64&&budget>0;tries++){
   const candidates=board.filter(b=>needs(b)&&!failed.has(b.p.id)).sort((a,b)=>a.count-b.count||(considered.get(a.p.id)??0)-(considered.get(b.p.id)??0));
   const b=candidates[0];if(!b)break;considered.set(b.p.id,++turn);
   const first=b.count===0?0:bandTurn++%BANDS.length;
   const order=[0,1,2,3].sort((i,j)=>b.bands[i]-b.bands[j]||((i-first+4)%4)-((j-first+4)%4));
   const position=pick(b.candidates??=candidatesNear(b.p),b.count<rules.nearbyCount?order:order.filter(i=>!b.bands[i]),spatial,occupied);
   if(!position){failed.add(b.p.id);continue;}
   const p={...position,id:randomUUID(),height:0,created:t,expires:t+rules.lifetimeMinutes*60_000,points:rules.points,winner:null,won_at:null,relevant:t};
   spatial.add(p);occupied.add(p.building_id);issued.push(p);budget--;
   for(const other of board)credit(other,p);
  }
  const published=issued.length?transaction(()=>issued.filter(p=>insert.run(
   p.id,world.revision,p.x,p.z,p.ground,p.created,p.expires,p.points,p.building_id,world.revision,p.building_id,t
  ).changes)):[];
  if(published.length){
   for(const p of published)points.set(p.id,p);
   // Announce publication, not changes in which existing waypoints a pilot can see.
   const eventId=randomUUID();
   for(const pilot of pilots)if(pilot.flightId&&published.some(p=>eligible(pilot,p)))
    refreshes.set(pilot.id,{id:eventId,at:t,flightId:pilot.flightId});
  }
 }
 function observe(id,p,t=now()){
  if(!placed(p))return [];
  let account;const won=[];
  for(const v of points.values()){
   if(v.winner||v.expires<=t||d2(p,v)>rules.radius**2||!reached(p,v,rules))continue;
   account??=accounts.get(id);
   if(!account)break;
   if(transaction(()=>{if(!claim.run(id,t,v.id,t).changes)return false;score.run(id,v.points);return true;})){
    v.winner=id;v.won_at=t;v.winner_name=account.username;won.push(v.id);
   }
  }
  return won;
 }
 function snapshot(pilot,t=now()){
  const result={id:null,started:null,status:pilot?usable(pilot)?'refreshing':'waiting':'pair',radius:rules.radius,minAgl:rules.minAgl,maxAgl:rules.maxAgl,targets:[]};
  if(!usable(pilot))return result;
  const near=[...points.values()].filter(p=>p.expires>t&&eligible(pilot,p)).sort((a,b)=>d2(pilot,a)-d2(pilot,b)||a.id.localeCompare(b.id));
  const available=near.filter(p=>!p.winner),chosen=[];
  for(const p of available)if(chosen.length<rules.nearbyCount&&!chosen.some(v=>bandOf(Math.sqrt(d2(pilot,p)))===bandOf(Math.sqrt(d2(pilot,v)))))chosen.push(p);
  for(const p of available)if(chosen.length<rules.nearbyCount&&!chosen.includes(p))chosen.push(p);
  chosen.sort((a,b)=>d2(pilot,a)-d2(pilot,b));
  const newest=chosen.reduce((a,b)=>!a||b.created>a.created?b:a,null);
  const finished=near.find(p=>p.winner&&p.won_at>=t-SHOW_CLAIM_MS);
  if(finished)chosen.push(finished);
  return {...result,id:newest?.id??null,started:newest?.created??null,status:newest?'ready':d2(pilot,pilot.origin)>(2*RANGE)**2?'outside':'refreshing',
   targets:chosen.map((v,i)=>({id:v.id,slot:i+1,x:v.x,z:v.z,distance:Math.round(Math.sqrt(d2(pilot,v))/100)*100,
    expires:v.expires,points:v.points,winner:v.winner_name??null,done:!!v.winner}))};
 }
 function refreshFor(pilot,t=now()){
  const event=usable(pilot)?refreshes.get(pilot.id):null;
  return event&&event.flightId===pilot.flightId&&t-event.at<=SHOW_REFRESH_MS?{id:event.id}:null;
 }
 const top=db.prepare('SELECT a.player_id AS id,a.username AS name,COALESCE(s.points,0) AS points FROM accounts a LEFT JOIN mission_scores s ON s.player_id=a.player_id ORDER BY points DESC,a.username_key ASC LIMIT 10');
 const own=db.prepare('SELECT a.player_id AS id,a.username AS name,COALESCE(s.points,0) AS points,1+(SELECT COUNT(*) FROM accounts b LEFT JOIN mission_scores t ON t.player_id=b.player_id WHERE COALESCE(t.points,0)>COALESCE(s.points,0) OR (COALESCE(t.points,0)=COALESCE(s.points,0) AND b.username_key<a.username_key)) AS rank FROM accounts a LEFT JOIN mission_scores s ON s.player_id=a.player_id WHERE a.player_id=?');
 return {sites,tick,observe,snapshot,refreshFor,leaderboard:id=>({top:top.all().map((v,i)=>({...v,rank:i+1})),own:id?own.get(id)??null:null})};
}
