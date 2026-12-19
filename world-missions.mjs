import {randomUUID,randomInt} from 'node:crypto';
import {contains} from './public/world-pack.mjs';
import {settlementCatalog} from './public/settlement-names.mjs';

// Fictional buildings only supply a recognizable map position. Check-in is still
// the existing non-contact waypoint rule and uses neither roof height nor collision data.
export const BANDS=Object.freeze([[2000,3000],[4000,8000],[9000,13000],[13001,16000]].map(Object.freeze));
const RANGE=16000,MARGIN=200,SPACING=850,RECENT_MS=60*60_000,SHOW_CLAIM_MS=45_000,SHOW_REFRESH_MS=25_000,REJOIN_MS=10*60_000;
export const DEFAULT_RULES=Object.freeze({
 nearbyCount:4,maxActive:64,refreshSeconds:12,inactiveHours:6,
 pointsByBand:Object.freeze([100,150,225,325]),radius:60,minAgl:20,maxAgl:250,
});
export function normalizeMissionRules(value={}){
 const n=(key,min,max)=>Number.isFinite(value?.[key])?Math.min(max,Math.max(min,Math.round(value[key]))):DEFAULT_RULES[key];
 const nearbyCount=n('nearbyCount',1,8);
 const custom=value?.pointsByBand;
 const pointsByBand=Array.isArray(custom)&&custom.length===4&&custom.every((p,i)=>Number.isSafeInteger(p)&&p>=1&&p<=10000&&(i===0||p>custom[i-1]))?[...custom]:DEFAULT_RULES.pointsByBand;
 return {...DEFAULT_RULES,nearbyCount,maxActive:Math.max(nearbyCount,n('maxActive',1,256)),
  refreshSeconds:n('refreshSeconds',5,120),inactiveHours:n('inactiveHours',1,168),pointsByBand};
}
const d2=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2;
const placed=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
const stationBand=q=>BANDS.findIndex(([min,max])=>q>=min**2&&q<=max**2);
const viable=(world,p)=>placed(p)&&contains(world,p.x-MARGIN,p.z-MARGIN)&&contains(world,p.x+MARGIN,p.z+MARGIN);
export function reached(p,t,rules=DEFAULT_RULES){
 return !!p&&[p.x,p.y,p.z,t.x,t.z,t.ground,t.height].every(Number.isFinite)&&d2(p,t)<=rules.radius**2&&p.y-t.ground>=Math.max(rules.minAgl,t.height+5)&&p.y-t.ground<=rules.maxAgl;
}

export function makeMissions({db,world,elevation,accounts,readBoards=()=>[],now=Date.now,rules=DEFAULT_RULES,random=randomInt}){
 rules=normalizeMissionRules(rules);
 const landmarks=[],sites=settlementCatalog(world,landmarks);
 const isStation=p=>placed(p)&&contains(world,p.x,p.z);
 const tileSize=world.tileSize,cell=n=>Math.floor(n/tileSize),key=(x,z)=>x+','+z;
 const landmarksByTile=new Map();
 for(const {buildingId,x,z} of landmarks){
  const p={building_id:buildingId,x,z};if(!viable(world,p))continue;
  const k=key(cell(x),cell(z));let list=landmarksByTile.get(k);
  if(!list)landmarksByTile.set(k,list=[]);
  list.push(p);
 }
 // Keep legacy rows and existing scores. Older unassigned rounds cannot be attributed to a board.
 db.exec(`CREATE TABLE IF NOT EXISTS mission_scores(player_id TEXT PRIMARY KEY,points INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS scenic_task_boards(revision TEXT NOT NULL,scope TEXT NOT NULL,seen INTEGER NOT NULL,PRIMARY KEY(revision,scope));
 CREATE TABLE IF NOT EXISTS scenic_board_sorties(revision TEXT NOT NULL,scope TEXT NOT NULL,player_id TEXT NOT NULL,flight_id TEXT NOT NULL,PRIMARY KEY(revision,scope,player_id));
 CREATE TABLE IF NOT EXISTS scenic_task_stations(revision TEXT NOT NULL,scope TEXT NOT NULL,player_id TEXT NOT NULL,x REAL NOT NULL,z REAL NOT NULL,PRIMARY KEY(revision,scope,player_id));
 CREATE TABLE IF NOT EXISTS scenic_board_tasks(id TEXT PRIMARY KEY,revision TEXT NOT NULL,scope TEXT NOT NULL,building_id TEXT NOT NULL,
  slot INTEGER NOT NULL,x REAL NOT NULL,z REAL NOT NULL,ground REAL NOT NULL,created INTEGER NOT NULL,band INTEGER NOT NULL,closed INTEGER);
 CREATE UNIQUE INDEX IF NOT EXISTS scenic_board_live_building ON scenic_board_tasks(revision,building_id) WHERE closed IS NULL;
 CREATE INDEX IF NOT EXISTS scenic_board_revision_closed ON scenic_board_tasks(revision,closed);
 CREATE INDEX IF NOT EXISTS scenic_board_revision_created ON scenic_board_tasks(revision,created);
 CREATE TABLE IF NOT EXISTS scenic_task_members(task_id TEXT NOT NULL,player_id TEXT NOT NULL,distance REAL NOT NULL,points INTEGER NOT NULL,
  done INTEGER,away INTEGER,left_room INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(task_id,player_id));`);
 const loadBoards=db.prepare('SELECT scope,seen FROM scenic_task_boards WHERE revision=?');
 const loadSorties=db.prepare('SELECT scope,player_id,flight_id FROM scenic_board_sorties WHERE revision=?');
 const saveSortie=db.prepare('INSERT INTO scenic_board_sorties VALUES(?,?,?,?) ON CONFLICT(revision,scope,player_id) DO UPDATE SET flight_id=excluded.flight_id');
 const removeSortie=db.prepare('DELETE FROM scenic_board_sorties WHERE revision=? AND scope=? AND player_id=?');
 const removeSorties=db.prepare('DELETE FROM scenic_board_sorties WHERE revision=? AND scope=?');
 const loadTasks=db.prepare('SELECT * FROM scenic_board_tasks WHERE revision=? AND closed IS NULL ORDER BY slot');
 const loadMembers=db.prepare('SELECT m.* FROM scenic_task_members m JOIN scenic_board_tasks t ON t.id=m.task_id WHERE t.revision=? AND t.closed IS NULL');
 const insertTask=db.prepare('INSERT OR IGNORE INTO scenic_board_tasks VALUES(?,?,?,?,?,?,?,?,?,?,NULL)');
 const insertMember=db.prepare('INSERT INTO scenic_task_members(task_id,player_id,distance,points) VALUES(?,?,?,?)');
 const updatePresence=db.prepare('UPDATE scenic_task_members SET away=?,left_room=? WHERE task_id=? AND player_id=?');
 const touchBoard=db.prepare('INSERT INTO scenic_task_boards VALUES(?,?,?) ON CONFLICT(revision,scope) DO UPDATE SET seen=excluded.seen');
 const removeBoard=db.prepare('DELETE FROM scenic_task_boards WHERE revision=? AND scope=?');
 const remember=db.prepare('INSERT INTO scenic_task_stations VALUES(?,?,?,?,?) ON CONFLICT(revision,scope,player_id) DO UPDATE SET x=excluded.x,z=excluded.z');
 const getStation=db.prepare('SELECT x,z FROM scenic_task_stations WHERE revision=? AND scope=? AND player_id=?');
 const removeStations=db.prepare('DELETE FROM scenic_task_stations WHERE revision=? AND scope=?');
 const recent=db.prepare('SELECT x,z FROM scenic_board_tasks WHERE revision=? AND created>=? ORDER BY created DESC LIMIT 4096');
 const closeTask=db.prepare('UPDATE scenic_board_tasks SET closed=? WHERE id=? AND closed IS NULL');
 const done=db.prepare('UPDATE scenic_task_members SET done=? WHERE task_id=? AND player_id=? AND done IS NULL AND left_room=0 AND EXISTS(SELECT 1 FROM scenic_board_tasks WHERE id=? AND closed IS NULL)');
 const score=db.prepare('INSERT INTO mission_scores VALUES(?,?) ON CONFLICT(player_id) DO UPDATE SET points=points+excluded.points');
 const boards=new Map(),loadedTasks=new Map(),refreshes=new Map();
 let nextRefresh=-Infinity,turn=0;
 function boardFor(scope){
  let board=boards.get(scope);
  if(!board){board={scope,tasks:new Map(),sorties:new Map(),pendingSortie:false,seen:null,considered:0,status:'waiting'};boards.set(scope,board);}
  return board;
 }
 for(const b of loadBoards.all(world.revision))boardFor(b.scope).seen=b.seen;
 for(const row of loadSorties.all(world.revision))boardFor(row.scope).sorties.set(row.player_id,row.flight_id);
 for(const t of loadTasks.all(world.revision)){
  const task={...t,height:0,members:new Map()};boardFor(t.scope).tasks.set(t.id,task);loadedTasks.set(t.id,task);
 }
 for(const m of loadMembers.all(world.revision))loadedTasks.get(m.task_id)?.members.set(m.player_id,m);
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
 function stationFor(scope,id){return getStation.get(world.revision,scope,id)??null;}
 function rememberStation(scope,id,station){if(scope&&id&&isStation(station))remember.run(world.revision,scope,id,station.x,station.z);}
 function recordSeen(board,t){
  if(board.seen===null||t-board.seen>=60_000){touchBoard.run(world.revision,board.scope,t);board.seen=t;}
 }
 function close(task,t){if(task.closed===null){closeTask.run(t,task.id);task.closed=t;}}
 function release(board,t){
  for(const task of board.tasks.values())close(task,t);
  removeBoard.run(world.revision,board.scope);removeStations.run(world.revision,board.scope);removeSorties.run(world.revision,board.scope);boards.delete(board.scope);
 }
 function present(task,m,away,left){
  if(m.away===away&&m.left_room===left)return;
  updatePresence.run(away,left,task.id,m.player_id);m.away=away;m.left_room=left;
 }
 function leave(scope,id,disband=false,t=now()){
  const b=boards.get(scope);
  if(disband){
   if(b)release(b,t);
   else{removeStations.run(world.revision,scope);removeSorties.run(world.revision,scope);}
  }else if(b){
   if(b.sorties.delete(id))removeSortie.run(world.revision,scope,id);
   for(const task of b.tasks.values()){
    const m=task.members.get(id);if(m&&task.closed===null)present(task,m,t,1);
   }
  }
 }
 function recipient(task,m){
  if(!isStation(m.station))return null;
  const gap=d2(m.station,task),band=stationBand(gap);if(band<0)return null;
  return {task_id:task.id,player_id:m.id,distance:Math.sqrt(gap),points:rules.pointsByBand[band],done:null,away:null,left_room:0,band};
 }
 function saveRecipient(task,m){insertMember.run(task.id,m.player_id,m.distance,m.points);task.members.set(m.player_id,m);}
 function pending(m){return m&&m.done===null&&m.left_room===0;}
 function reconcile(board,group,t){
  const roster=group.members;
  for(const task of board.tasks.values()){
   if(task.closed!==null)continue;
   for(const member of roster.values()){
    const m=task.members.get(member.id);
    if(m){present(task,m,null,0);continue;}
    const row=recipient(task,member);if(row)saveRecipient(task,row);
   }
   for(const m of task.members.values())if(!roster.has(m.player_id)&&m.away===null)present(task,m,t,m.left_room);
   if(![...task.members.values()].some(m=>pending(m)&&(roster.has(m.player_id)||t-m.away<REJOIN_MS)))close(task,t);
  }
 }
 function addRecent(points){
  const cells=new Map(),cell=v=>Math.floor(v/SPACING),key=(x,z)=>x+','+z;
  const add=p=>{const k=key(cell(p.x),cell(p.z));let list=cells.get(k);if(!list)cells.set(k,list=[]);list.push(p);};
  points.forEach(add);
  return {add,near(p){
   const x=cell(p.x),z=cell(p.z);
   for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++)if(cells.get(key(x+dx,z+dz))?.some(v=>d2(p,v)<SPACING**2))return true;
   return false;
  }};
 }
 function candidatesNear(members){
  const stations=[...members.values()].map(m=>m.station),buckets=[[],[],[],[]];
  const minX=cell(Math.max(...stations.map(p=>p.x))-RANGE),maxX=cell(Math.min(...stations.map(p=>p.x))+RANGE);
  const minZ=cell(Math.max(...stations.map(p=>p.z))-RANGE),maxZ=cell(Math.min(...stations.map(p=>p.z))+RANGE);
  for(let z=minZ;z<=maxZ;z++)for(let x=minX;x<=maxX;x++)for(const p of landmarksByTile.get(key(x,z))??[]){
   let band=0,shared=true;
   for(const station of stations){const i=stationBand(d2(station,p));if(i<0){shared=false;break;}band=Math.max(band,i);}
   if(shared)buckets[band].push(p);
  }
  return buckets;
 }
 function pick(buckets,order,spatial,occupied){
  for(const band of order){
   const list=buckets[band];
   while(list.length){
    const i=random(list.length),p=list[i];list[i]=list.at(-1);list.pop();
    if(occupied.has(p.building_id)||spatial.near(p))continue;
    const ground=elevation(p.x,p.z);if(Number.isFinite(ground))return {...p,ground,band};
   }
  }
  return null;
 }
 function tick(t=now(),sortie=false){
  if(t<nextRefresh&&!sortie)return;
  if(t>=nextRefresh)nextRefresh=t+rules.refreshSeconds*1000;
  const groups=new Map(readBoards().filter(g=>typeof g?.scope==='string').map(g=>[g.scope,{...g,members:new Map(g.members.map(m=>[m.id,m]))}]));
  for(const [scope,v] of refreshes)if(t-v.at>SHOW_REFRESH_MS)refreshes.delete(scope);
  const queue=[],active=[],fresh=new Set();
  for(const group of groups.values()){
   if(!group.active)continue;
   const board=boardFor(group.scope);
   const departures=[...group.members.values()].filter(m=>m.flightId&&board.sorties.get(m.id)!==m.flightId);
   if(departures.length)board.pendingSortie=true;
   if(board.pendingSortie&&[...group.members.values()].some(m=>m.flightId&&isStation(m.station))){
    // Retire the old board as a unit; historical completions and scores stay in SQLite.
    transaction(()=>{
     for(const task of board.tasks.values())if(task.closed===null)closeTask.run(t,task.id);
     for(const m of departures)saveSortie.run(world.revision,board.scope,m.id,m.flightId);
    });
    for(const m of departures)board.sorties.set(m.id,m.flightId);
    board.tasks.clear();refreshes.delete(board.scope);board.pendingSortie=false;
    fresh.add(board.scope);
   }
  }
  for(const [scope,board] of boards){
   const group=groups.get(scope);
   if((scope.startsWith('team:')&&!group)||(!group?.online&&board.seen!==null&&t-board.seen>=rules.inactiveHours*3600_000)){
    release(board,t);continue;
   }
   for(const [id,p] of board.tasks)if(p.closed!==null&&p.closed<t-SHOW_CLAIM_MS)board.tasks.delete(id);
   if(group?.online&&board.seen!==null)recordSeen(board,t);
   if(group?.members.size)reconcile(board,group,t);
   for(const task of board.tasks.values())if(task.closed===null)active.push(task);
   if(!group&&!board.tasks.size&&board.seen===null)boards.delete(scope);
  }
  for(const group of groups.values()){
   if(!group.online)continue;
   const board=boardFor(group.scope),count=[...board.tasks.values()].filter(p=>p.closed===null&&[...group.members.keys()].some(id=>pending(p.members.get(id)))).length;
   const anchored=new Map([...group.members].filter(([,member])=>isStation(member.station)));
   // A late, not-yet-planned player never blocks the currently flying crew.
   // A planned/remembered station participates; the late player's own launch will refresh the single team board.
   board.status=anchored.size?'refreshing':'waitingStations';
   if(!group.active||board.status==='waitingStations'||count>=rules.nearbyCount)continue;
   queue.push({board,group:{...group,members:anchored},count,fresh:fresh.has(board.scope)});
  }
  let budget=Math.min(16,rules.maxActive-active.length);
  if(budget<=0||!queue.length)return;
  const spatial=addRecent([...recent.all(world.revision,t-RECENT_MS),...active]),occupied=new Set(active.map(p=>p.building_id));
  const published=new Set();
  for(let tries=0;tries<64&&budget>0&&queue.length;tries++){
   queue.sort((a,b)=>Number(b.fresh)-Number(a.fresh)||a.count-b.count||a.board.considered-b.board.considered);
   const row=queue[0],{board,group}=row;board.considered=++turn;
   const used=[...board.tasks.values()],counts=[0,0,0,0];
   for(const p of used)if(p.closed===null)counts[p.band]++;
   const order=[0,1,2,3].sort((a,b)=>counts[a]-counts[b]);
   const position=pick(row.candidates??=candidatesNear(group.members),order,spatial,occupied);
   if(!position){board.status='noCommon';queue.shift();continue;}
   const slots=new Set(used.map(p=>p.slot));let slot=1;while(slots.has(slot))slot++;
   const task={...position,id:randomUUID(),scope:board.scope,slot,created:t,closed:null,height:0,members:new Map()};
   const recipients=[...group.members.values()].map(m=>recipient(task,m));
   if(recipients.some(m=>!m))continue;
   const saved=transaction(()=>{
    if(!insertTask.run(task.id,world.revision,task.scope,task.building_id,slot,task.x,task.z,task.ground,t,task.band).changes)return false;
    for(const m of recipients)saveRecipient(task,m);
    recordSeen(board,t);return true;
   });
   if(!saved){occupied.add(task.building_id);continue;}
   board.tasks.set(task.id,task);spatial.add(task);occupied.add(task.building_id);published.add(board.scope);
   budget--;if(++row.count>=rules.nearbyCount)queue.shift();
  }
  for(const scope of published){
   const flights=new Map([...groups.get(scope).members.values()].filter(m=>m.flightId).map(m=>[m.id,m.flightId]));
   refreshes.set(scope,{id:randomUUID(),at:t,flights});
  }
 }
 function observe(scope,id,p,t=now(),flightId=null){
  if(!placed(p))return [];
  const board=boards.get(scope),won=[];if(!board||board.pendingSortie||flightId&&board.sorties.get(id)!==flightId)return won;
  for(const task of board.tasks.values()){
   const member=task.members.get(id);
   if(task.closed!==null||!pending(member)||!reached(p,task,rules))continue;
   if(transaction(()=>{
    if(!done.run(t,task.id,id,task.id).changes)return false;
    if(member.points&&accounts.get(id))score.run(id,member.points);
    return true;
   })){member.done=t;won.push(task.id);}
  }
  return won;
 }
 function snapshot(view,t=now()){
  const board=boards.get(view?.scope),team=view?.scope?.startsWith('team:')??false,canScore=view?!!accounts.get(view.id):false;
  // A newly started flight must never be handed its previous or unassigned board while scheduling catches up.
  const pending=!!(view?.flightId&&board?.sorties.get(view.id)!==view.flightId)||board?.pendingSortie;
  const tasks=[...(pending?[]:board?.tasks.values()??[])].filter(p=>p.closed===null||p.closed>=t-SHOW_CLAIM_MS).sort((a,b)=>a.slot-b.slot);
  const open=tasks.find(p=>p.closed===null);
  return {id:open?.id??null,started:open?.created??null,team,status:open?'ready':pending?'refreshing':view?board?.status??'waiting':'pair',
   radius:rules.radius,minAgl:rules.minAgl,maxAgl:rules.maxAgl,targets:tasks.map(p=>{
    const m=p.members.get(view?.id),crew=[...p.members.values()].filter(m=>!m.left_room&&(m.away===null||t-m.away<REJOIN_MS));
    return {id:p.id,slot:p.slot,x:p.x,z:p.z,distance:m?Math.round(m.distance/100)*100:null,
     points:m?(canScore?m.points:0):null,done:m?.done!=null,assigned:!!m&&!m.left_room,closed:p.closed!==null,
     teamDone:team?crew.filter(m=>m.done!==null).length:null,teamTotal:team?crew.length:null};
   })};
 }
 function refreshFor(view,t=now()){
  const event=refreshes.get(view?.scope);
  return view?.flightId&&event?.flights.get(view.id)===view.flightId&&t-event.at<=SHOW_REFRESH_MS?{id:event.id}:null;
 }
 const top=db.prepare('SELECT a.player_id AS id,a.username AS name,COALESCE(s.points,0) AS points FROM accounts a LEFT JOIN mission_scores s ON s.player_id=a.player_id ORDER BY points DESC,a.username_key ASC LIMIT 10');
 const own=db.prepare('SELECT a.player_id AS id,a.username AS name,COALESCE(s.points,0) AS points,1+(SELECT COUNT(*) FROM accounts b LEFT JOIN mission_scores t ON t.player_id=b.player_id WHERE COALESCE(t.points,0)>COALESCE(s.points,0) OR (COALESCE(t.points,0)=COALESCE(s.points,0) AND b.username_key<a.username_key)) AS rank FROM accounts a LEFT JOIN mission_scores s ON s.player_id=a.player_id WHERE a.player_id=?');
 return {sites,tick,observe,snapshot,refreshFor,leave,stationFor,rememberStation,leaderboard:id=>({top:top.all().map((v,i)=>({...v,rank:i+1})),own:id?own.get(id)??null:null})};
}
