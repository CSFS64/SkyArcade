import {randomUUID,randomInt} from 'node:crypto';
import {settlementCatalog} from './public/settlement-names.mjs';
export const DEFAULT_RULES=Object.freeze({count:3,points:100,radius:60,minAgl:20,maxAgl:250,roundMs:20*60*1000,breakMs:10000});
export function reached(p,t,rules=DEFAULT_RULES){
 return !!p&&[p.x,p.y,p.z,t.x,t.z,t.ground,t.height].every(Number.isFinite)&&Math.hypot(p.x-t.x,p.z-t.z)<=rules.radius&&p.y-t.ground>=Math.max(rules.minAgl,t.height+5)&&p.y-t.ground<=rules.maxAgl;
}
export function makeMissions({db,world,elevation,accounts,now=Date.now,rules=DEFAULT_RULES,random=randomInt}){
 const pool=[],sites=settlementCatalog(world,pool);
 db.exec(`CREATE TABLE IF NOT EXISTS mission_rounds(id TEXT PRIMARY KEY,revision TEXT NOT NULL,started INTEGER NOT NULL,deadline INTEGER NOT NULL,closed INTEGER);
 CREATE TABLE IF NOT EXISTS mission_targets(round_id TEXT NOT NULL,slot INTEGER NOT NULL,building_id TEXT NOT NULL,x REAL NOT NULL,z REAL NOT NULL,ground REAL NOT NULL,height REAL NOT NULL,points INTEGER NOT NULL,winner TEXT,won_at INTEGER,PRIMARY KEY(round_id,slot));
 CREATE TABLE IF NOT EXISTS mission_scores(player_id TEXT PRIMARY KEY,points INTEGER NOT NULL DEFAULT 0);`);
 const current=db.prepare('SELECT * FROM mission_rounds WHERE revision=? ORDER BY started DESC,rowid DESC LIMIT 1');
 const getTargets=db.prepare('SELECT t.*,a.username AS winner_name FROM mission_targets t LEFT JOIN accounts a ON a.player_id=t.winner WHERE round_id=? ORDER BY slot');
 const claim=db.prepare('UPDATE mission_targets SET winner=?,won_at=? WHERE round_id=? AND slot=? AND winner IS NULL');
 const score=db.prepare('INSERT INTO mission_scores VALUES(?,?) ON CONFLICT(player_id) DO UPDATE SET points=points+excluded.points');
 const insertRound=db.prepare('INSERT INTO mission_rounds VALUES(?,?,?,?,NULL)');
 const insertTarget=db.prepare('INSERT INTO mission_targets VALUES(?,?,?,?,?,?,?,?,NULL,NULL)');
 const close=db.prepare('UPDATE mission_rounds SET closed=? WHERE id=? AND closed IS NULL');
 let round=current.get(world.revision),targets=round?getTargets.all(round.id):[];
 const byBuilding=new Map(pool.map(p=>[p.buildingId,p]));
 if(round&&targets.some(t=>{const p=byBuilding.get(t.building_id);return !p||Math.hypot(p.x-t.x,p.z-t.z)>.01||Math.abs(p.height-t.height)>.01;})){close.run(now(),round.id);round=null;targets=[];}
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
 function start(t){
  const id=randomUUID(),chosen=[],available=pool.slice();
  // Prefer different settlements, but still select a specific residential building.
  while(available.length&&chosen.length<rules.count){
   const p=available[random(available.length)];chosen.push(p);
   for(let i=available.length-1;i>=0;i--)if(available[i].siteId===p.siteId)available.splice(i,1);
  }
  transaction(()=>{insertRound.run(id,world.revision,t,t+rules.roundMs);chosen.forEach((p,i)=>insertTarget.run(id,i+1,p.buildingId,p.x,p.z,elevation(p.x,p.z),p.height,rules.points));});
  round=current.get(world.revision);targets=getTargets.all(id);
 }
 function tick(t=now()){
  if(!pool.length)return;
  if(!round){start(t);return;}
  if(round.closed===null&&(t>=round.deadline||targets.every(v=>v.winner!==null))){close.run(t,round.id);round={...round,closed:t};}
  if(round.closed!==null&&t>=round.closed+rules.breakMs)start(t);
 }
 function observe(id,p,t=now()){
  if(!round||round.closed!==null||t>=round.deadline||!accounts.get(id))return [];
  const won=[];
  for(const v of targets){if(v.winner!==null||!reached(p,v,rules))continue;
   if(transaction(()=>{if(!claim.run(id,t,round.id,v.slot).changes)return false;score.run(id,v.points);return true;}))won.push(v.slot);
  }
  if(won.length){targets=getTargets.all(round.id);tick(t);}return won;
 }
 function snapshot(){return {id:round?.id??null,started:round?.started??null,deadline:round?.deadline??null,closed:round?.closed??null,radius:rules.radius,minAgl:rules.minAgl,maxAgl:rules.maxAgl,targets:targets.map(v=>({slot:v.slot,buildingId:v.building_id,x:v.x,z:v.z,points:v.points,winner:v.winner_name??null,done:v.winner!==null,expired:round.closed!==null&&v.winner===null}))};}
 const top=db.prepare('SELECT a.player_id AS id,a.username AS name,COALESCE(s.points,0) AS points FROM accounts a LEFT JOIN mission_scores s ON s.player_id=a.player_id ORDER BY points DESC,a.username_key ASC LIMIT 10');
 const own=db.prepare('SELECT a.player_id AS id,a.username AS name,COALESCE(s.points,0) AS points,1+(SELECT COUNT(*) FROM accounts b LEFT JOIN mission_scores t ON t.player_id=b.player_id WHERE COALESCE(t.points,0)>COALESCE(s.points,0) OR (COALESCE(t.points,0)=COALESCE(s.points,0) AND b.username_key<a.username_key)) AS rank FROM accounts a LEFT JOIN mission_scores s ON s.player_id=a.player_id WHERE a.player_id=?');
 return {sites,tick,observe,snapshot,leaderboard:id=>({top:top.all().map((v,i)=>({...v,rank:i+1})),own:id?own.get(id)??null:null})};
}
