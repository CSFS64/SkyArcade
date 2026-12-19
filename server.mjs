import {attachFlightSocket,makeReplay,enqueue,consume} from './flight-replay.mjs';
import {protocol} from './public/fdm/engine.mjs';
import {readClock,clockEpoch,clockRate,defaultClock} from './world-clock-store.mjs';
import {makeSharedAmbient,AMBIENT_TICK_MS} from './shared-ambient.mjs';
import {VEHICLE_ART} from './public/vehicle-art.mjs';
import { CivilianFDM } from './fdm.mjs';
import { createWeather } from './weather.mjs';
import {contactWorker} from './contact-worker.mjs';
import {gameEnd,gameEndMessage,spawnAfterGroundContact,isCrash} from './game-end.mjs';
import {makeCrashEvents,groundImpact} from './crash-events.mjs';
import { normalizePresentation } from './public/video-preview.mjs';
import { elevation, contains } from './public/world-pack.mjs';
import { activePack, allowedAsset } from './world-store.mjs';
import { spawnSpec, findSpawn, randomSpawn } from './dev-spawn.mjs';
import {makeFlightTeams,teamAnchor} from './flight-teams.mjs';
import {makeTeamPresence} from './team-presence.mjs';
import {normalizeHudShare} from './public/hud-compass.mjs';
import { createServer } from 'node:http';
import { clientUpdate } from './client-update.mjs';
import { maintenanceWindow } from './maintenance-window.mjs';
import {makeGroundStation,groundMapAssets,groundMapBundle} from './ground-station.mjs';
import {newTrail,recordTrail,groundSnapshot} from './ground-tracks.mjs';
import {makeAccounts} from './accounts.mjs';
import {makeMissions} from './world-missions.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { mkdirSync, existsSync, createReadStream, statSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const visitMode=process.argv.includes('--visit');
const maintenanceFlag=resolve(process.env.SKY_MAINTENANCE_FLAG||resolve(root,'maintenance.flag'));

const maintenanceEntryRoutes=new Set(['/api/account/login','/api/account/register','/api/account/continue','/api/join','/api/civilian/begin']);
const pack=activePack(root);
const dbPath=resolve(process.env.SKY_DB || resolve(root,'data','sky.sqlite'));
mkdirSync(dirname(dbPath),{recursive:true});
const clockPath=resolve(process.env.SKY_CLOCK||resolve(dirname(dbPath),'world-clock.json'));
let clockConfig=defaultClock();
const presentationPath=resolve(process.env.SKY_PRESENTATION||resolve(root,'presentation.json'));
let presentation=normalizePresentation();
function readPresentation(){try{presentation=normalizePresentation(JSON.parse(readFileSync(presentationPath,'utf8')))}catch(e){if(e.code!=='ENOENT')console.warn('Presentation: '+e.message)}return presentation;}
const db=new DatabaseSync(dbPath);
const maintenance=maintenanceWindow({db,file:maintenanceFlag,...(process.env.NODE_ENV==='test'&&Number(process.env.SKY_TEST_MAINTENANCE_MS)>0?
 {grace:Number(process.env.SKY_TEST_MAINTENANCE_MS)}:{})});
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, qx REAL NOT NULL, qy REAL NOT NULL, qz REAL NOT NULL, qw REAL NOT NULL);
CREATE TABLE IF NOT EXISTS retired_account_sessions(player_id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, cause TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS world(id INTEGER PRIMARY KEY CHECK(id=1), seed INTEGER NOT NULL, version INTEGER NOT NULL);
INSERT OR IGNORE INTO world VALUES(1,27183,1);
CREATE TABLE IF NOT EXISTS map_state(id INTEGER PRIMARY KEY CHECK(id=1), active_id TEXT NOT NULL);
INSERT OR IGNORE INTO map_state VALUES(1,'island');
CREATE TABLE IF NOT EXISTS map_positions(map_id TEXT NOT NULL, player_id TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL,z REAL NOT NULL,qx REAL NOT NULL,qy REAL NOT NULL,qz REAL NOT NULL,qw REAL NOT NULL,PRIMARY KEY(map_id,player_id));`);
// Archive the previous map's positions transactionally; preserve tokens and other saves.
const oldMap=db.prepare('SELECT active_id FROM map_state WHERE id=1').get().active_id;
if(oldMap!==pack.id){db.exec('BEGIN IMMEDIATE');try{
 db.prepare('INSERT OR REPLACE INTO map_positions SELECT ?,id,x,y,z,qx,qy,qz,qw FROM players').run(oldMap);
 const prev=db.prepare('SELECT * FROM map_positions WHERE map_id=? AND player_id=?');
 const update=db.prepare('UPDATE players SET x=?,y=?,z=?,qx=?,qy=?,qz=?,qw=? WHERE id=?');
 for(const row of db.prepare('SELECT id FROM players').all()){
  const saved=prev.get(pack.id,row.id),s=saved&&contains(pack,saved.x,saved.z)?saved:{...pack.spawn,qx:0,qy:0,qz:0,qw:1};
  update.run(s.x,s.y,s.z,s.qx,s.qy,s.qz,s.qw,row.id);
 }
 db.prepare('UPDATE map_state SET active_id=? WHERE id=1').run(pack.id);db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}}

const fdm=new CivilianFDM(); const flights=new Map();
const live=new Map(); const timeout=120000,flightRecoveryMs=50000; const colorList=[0xeca96e,0x83bce0,0xd1d78c,0xf09ea7,0xbba7ec];
const publicPlayer=p=>({id:p.id,name:p.name,power:flights.get(p.id)?.state?.power??0,x:p.x,y:p.y,z:p.z,qx:p.qx,qy:p.qy,qz:p.qz,qw:p.qw,color:colorList[parseInt(p.id.slice(0,2),16)%colorList.length]});
const lookup=db.prepare('SELECT * FROM players WHERE token=?');
const legacy=db.prepare('SELECT seed,version FROM world WHERE id=1').get();
const world={...pack,seed:pack.generator==='legacy-island-v1'?legacy.seed:pack.seed};
world.revision=createHash('sha256').update(JSON.stringify(world)).digest('hex');
const accounts=makeAccounts(db),MISSION_PILOT_TTL=15_000;
function missionRules(){
 try{return JSON.parse(readFileSync(resolve(process.env.SKY_MISSIONS_CONFIG||resolve(root,'mission-rules.json')),'utf8'));}
 catch(e){if(e.code!=='ENOENT')console.warn('Scenic check-ins: '+e.message);return undefined;}
}
// Spawn mode (--spawn=random|saved|largest|town|village|x,z, default random): see dev-spawn.mjs.
const spawnMode=spawnSpec()||'random',randomMode=spawnMode==='random';
const devSpawn=findSpawn(world,spawnMode),spawnPoint=devSpawn||world.spawn;
const nextSpawn=()=>randomMode?randomSpawn(world):spawnPoint;
// Membership and following preferences are stored per map revision.
db.exec('CREATE TABLE IF NOT EXISTS flight_teams(world_revision TEXT PRIMARY KEY, records TEXT NOT NULL)');
const activeTeamFlight=id=>{
 const entry=flights.get(id);return entry&&!entry.ended&&performance.now()-entry.contact<=timeout?entry:null;
};
const readTeams=db.prepare('SELECT records FROM flight_teams WHERE world_revision=?');
const writeTeams=db.prepare('INSERT INTO flight_teams(world_revision,records) VALUES(?,?) ON CONFLICT(world_revision) DO UPDATE SET records=excluded.records');
const presence=makeTeamPresence();
const teams=makeFlightTeams({
 chooseHost:n=>randomInt(n),
 load:()=>JSON.parse(readTeams.get(world.revision)?.records??'[]'),
 save:records=>writeTeams.run(world.revision,JSON.stringify(records)),
 makeCode:()=>randomBytes(4).toString('hex').toUpperCase(),
 makeMissionKey:()=>randomBytes(12).toString('hex'),
 liveAnchor:(id,code)=>{
  const s=activeTeamFlight(id)?.teamStart;
  if(s?.code!==code)return null;
  if(s.host&&s.shared)return s.shared;
  return teamAnchor(s.start,(x,z)=>contains(world,x,z),(x,z)=>elevation(world,x,z));
 },
 member:id=>{
  const row=playerById.get(id),f=activeTeamFlight(id),s=f?.state;
  return {name:row?.name,current:s&&!f.initializing&&!f.held?{x:s.x,z:s.z}:null};
 },
 selectPoint:({x,z},host)=>{
  if(!contains(world,x,z))return null;
  const h=elevation(world,x,z);if(!Number.isFinite(h))return null;
  const p={x,y:Math.max(350,h+100),z};
  return host?teamAnchor(p,(x,z)=>contains(world,x,z),(x,z)=>elevation(world,x,z)):p;
 },
});
// Ground station of each player's current flight: the ground point below where it spawned.
const stations=new Map(),stationAt=s=>({x:s.x,z:s.z,y:elevation(world,s.x,s.z)});
const missionOnline=new Map(),missionScope=id=>teams.missionIdentity(id)?.scope??'pilot:'+id;
function missionFlight(id,scope,stamp){
 const f=flights.get(id);
 return f?.missionScope===scope&&!f.ended&&!f.initializing&&!f.held&&f.state&&stamp-f.contact<=MISSION_PILOT_TTL?f:null;
}
function missionViewer(id,stamp=performance.now()){
 if(!id)return null;
 const scope=missionScope(id);
 return {id,scope,flightId:missionFlight(id,scope,stamp)?.checkinFlightId??null};
}
function readMissionBoards(){
 const stamp=performance.now(),groups=[],assigned=new Set();
 for(const [id,seen] of missionOnline)if(stamp-seen>45_000)missionOnline.delete(id);
 for(const room of teams.missionRooms()){
  let active=false,online=false;
  const members=room.members.map(({id,planned})=>{
   assigned.add(id);const f=missionFlight(id,room.scope,stamp);
   active||=!!f;online||=!!f||missionOnline.has(id);
   // A planned ground station is only a fallback while that member is not flying.
   // Never use a player's aircraft pose as a board origin.
   return {id,flightId:f?.checkinFlightId??null,station:f?stations.get(id):planned??missions.stationFor(room.scope,id)};
  });
  groups.push({scope:room.scope,members,active,online});
 }
 for(const id of new Set([...flights.keys(),...missionOnline.keys()])){
  if(assigned.has(id))continue;
  const scope='pilot:'+id,f=missionFlight(id,scope,stamp),online=!!f||missionOnline.has(id);
  if(online)groups.push({scope,members:[{id,flightId:f?.checkinFlightId??null,station:f?stations.get(id):missions.stationFor(scope,id)}],active:!!f,online});
 }
 return groups;
}
const missions=makeMissions({db,world,accounts,rules:missionRules(),elevation:(x,z)=>elevation(world,x,z),readBoards:readMissionBoards});
let missionSortie=false;
missions.tick();const missionTimer=setInterval(()=>{
 const sortie=missionSortie;missionSortie=false;
 try{missions.tick(undefined,sortie);}catch(e){missionSortie||=sortie;console.warn('Mission rotation:',e.message);}
},1000);missionTimer.unref();
console.log('Spawn mode: '+spawnMode);
if(devSpawn){db.prepare('UPDATE players SET x=?,y=?,z=?,qx=0,qy=0,qz=0,qw=1').run(devSpawn.x,devSpawn.y,devSpawn.z);console.log(`Test spawn: ${devSpawn.label} -> x=${devSpawn.x.toFixed(0)} z=${devSpawn.z.toFixed(0)}`);}
const weatherSeed=randomBytes(4).readUInt32LE(),weatherEpoch=performance.now();
const currentWeather=createWeather(weatherSeed,()=>performance.now()-weatherEpoch);
const contacts=world.generator==='fictional-rolling-v1'?contactWorker(world):null;
const crashes=makeCrashEvents({environment:contacts?p=>contacts.environment(p):null,blast:contacts?(p,W)=>contacts.blast(p,W):null,restore:contacts?()=>contacts.restore():null});
const crashState=(seq,dseq)=>({...crashes.since(seq),...crashes.damageSince(dseq)});
const ambient=makeSharedAmbient(world,VEHICLE_ART.filter(a=>existsSync(resolve(root,'public/assets/models/vehicles',a.id+'.glb'))).map(a=>a.id));
const playerById=db.prepare('SELECT * FROM players WHERE id=?');
const updateToken=db.prepare('UPDATE players SET token=? WHERE id=?');
const rememberedExit=db.prepare('SELECT cause FROM retired_account_sessions WHERE token_hash=?');
const rememberExit=db.prepare('INSERT INTO retired_account_sessions(player_id,token_hash,cause) VALUES(?,?,?) ON CONFLICT(player_id) DO UPDATE SET token_hash=excluded.token_hash,cause=excluded.cause');
const tokenDigest=value=>createHash('sha256').update(value).digest('hex');
const bearer=req=>String(req.headers.authorization||'').replace(/^Bearer /,'');
function invalidSession(res,value){
 const cause=typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)?rememberedExit.get(tokenDigest(value))?.cause:null;
 if(cause==='maintenance')return json(res,401,{error:'服务器维护，当前账号已自动下线。',code:'session_maintenance'});
 return json(res,401,{error:cause==='replaced'?'此账号已在另一窗口或设备登录。':'会话已失效，请重新登录。',code:cause==='replaced'?'session_replaced':'session_invalid'});
}
function rotateAccountSession(id,cause,expected=null){
 const token=randomBytes(32).toString('hex');db.exec('BEGIN IMMEDIATE');
 try{
  const old=playerById.get(id);
  if(!old||expected!==null&&old.token!==expected){db.exec('ROLLBACK');return null;}
  rememberExit.run(id,tokenDigest(old.token),cause);
  updateToken.run(token,id);db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 return lookup.get(token);
}
function newPlayer(name){const id=randomBytes(12).toString('hex'),token=randomBytes(32).toString('hex');db.prepare('INSERT INTO players VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,token,name,spawnPoint.x,spawnPoint.y,spawnPoint.z,0,0,0,1);return lookup.get(token);}
function noteOnline(p){if(p)maintenance.note(p.id,tokenDigest(p.token));}
function maintenanceState(force=false){return maintenance.poll(parts=>{
 const ended=[];
 for(const [id,digest] of parts){
  const p=playerById.get(id);
  if(!p||tokenDigest(p.token)!==digest)continue;
  const flight=flights.get(id);
  if(flight?.state&&!flight.ended)storePose(p,flight.state);
  if(!rotateAccountSession(id,'maintenance',p.token))continue;
  stopPlayer(id);watchIntents.delete(id);missionOnline.delete(id);presence.forget(id);
  groundStation.revokePlayer(id);ended.push(id);
 }
 if(ended.length)teams.disconnect(ended);
 closeSockets.disconnect();
},force);}
function stopPlayer(id){live.delete(id);if(flights.has(id)){const replay=flights.get(id).replay;flights.delete(id);if(!replay)fdm.call({op:'drop',id}).catch(()=>{});}}
const missionPresentationPath=resolve(process.env.SKY_MISSION_PRESENTATION||resolve(root,'mission-presentation.json'));
const missionBoardCopy={
 title:'任务',count:'{count} 个',checkin:'航点 {radius} 米内、离地 {minAgl}–{maxAgl} 米可打卡。',
 pair:'配对游戏后可查看任务。',waiting:'起飞后可查看任务。',refreshing:'暂无可用任务。',
 waitingStations:'等待队员确定地面站。',noCommon:'暂没有符合当前地面站范围的新任务。',
 outside:'请先朝本次起飞区域返回。',unavailable:'暂时无法读取任务。',
 waypoint:'航点 {slot} · {points} 分',meters:'{distance} 米',kilometers:'{distance} 公里',
 remaining:'{distance} · 剩 {minutes} 分钟',expired:'{distance} · 已过期',
 retained:'距地面站 {distance} · 保留至完成',unassigned:'这项任务尚未分配给你',neutralScore:'—',crewProgress:'队伍进度 {done}/{total}',
 completed:'已完成',completedBy:'已完成 · {winner}',coordinates:'X {x} · Z {z}',
};
function missionPresentation(){
 let p;try{p=JSON.parse(readFileSync(missionPresentationPath,'utf8'));}catch{}
 const copy=(value,fallback,limit)=>typeof value==='string'?value.slice(0,limit):fallback;
 const board=Object.fromEntries(Object.entries(missionBoardCopy).map(([key,fallback])=>[key,copy(p?.board?.[key],fallback,160)]));
 return {speaker:copy(p?.speaker,'世界任务中心',80),message:copy(p?.message,'任务已刷新。',500),
  avatar:typeof p?.avatar==='string'&&/^\/(?!\/)[a-zA-Z0-9_./-]+$/.test(p.avatar)?p.avatar:'/mission-avatar.svg',
  durationMs:Math.max(2000,Math.min(20000,Number(p?.durationMs)||7000)),board};
}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function readBody(req){let s='';for await(const b of req){s+=b;if(s.length>8192)throw Error('body too large');}return JSON.parse(s||'{}');}
const active=()=>{const now=Date.now();for(const [id,p] of live)if(now-p.at>timeout)live.delete(id);return [...live.values()].map(p=>publicPlayer(p.player));};
function mark(p){live.set(p.id,{player:p,at:Date.now()});}
function valid(p){if(!p||!['x','y','z','qx','qy','qz','qw'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k])))return false;let n=Math.hypot(p.qx,p.qy,p.qz,p.qw);return contains(world,p.x,p.z)&&p.y>=20&&p.y<=1400&&Math.abs(n-1)<0.02;}
const clientPath=resolve(root,'client-dist.json');
const clientDist=existsSync(clientPath)?JSON.parse(readFileSync(clientPath,'utf8')):null;
const routes={'/game-end.mjs':['game-end.mjs','text/javascript; charset=utf-8'],'/hud-compass.mjs':['public/hud-compass.mjs','text/javascript; charset=utf-8'],'/video-preview.mjs':['public/video-preview.mjs','text/javascript; charset=utf-8'],'/video-codec-worker.mjs':['public/video-codec-worker.mjs','text/javascript; charset=utf-8'],'/world-light.mjs':['public/world-light.mjs','text/javascript; charset=utf-8'],'/visual-lighting.mjs':['public/visual-lighting.mjs','text/javascript; charset=utf-8'],'/thermal.mjs':['public/thermal.mjs','text/javascript; charset=utf-8'],'/thermal-output.mjs':['public/thermal-output.mjs','text/javascript; charset=utf-8'],'/atmosphere.mjs':['public/atmosphere.mjs','text/javascript; charset=utf-8'],'/countryside-layout.mjs':['public/countryside-layout.mjs','text/javascript; charset=utf-8'],'/countryside-props.mjs':['public/countryside-props.mjs','text/javascript; charset=utf-8'],'/assets/landscape-art.js':['public/assets/landscape-art.js','text/javascript; charset=utf-8'],'/assets/landscape-worker.js':['public/assets/landscape-worker.js','text/javascript; charset=utf-8'],'/world-pack.mjs':['public/world-pack.mjs','text/javascript; charset=utf-8'],'/stream-terrain.mjs':['public/stream-terrain.mjs','text/javascript; charset=utf-8'],'/controller.mjs':['public/controller.mjs','text/javascript; charset=utf-8'],'/assets/tree-broad.png':['public/assets/tree-broad.png','image/png'],'/assets/tree-pine.png':['public/assets/tree-pine.png','image/png'],'/assets/tree-broad-top.png':['public/assets/tree-broad-top.png','image/png'],'/assets/tree-pine-top.png':['public/assets/tree-pine-top.png','image/png'],'/':['public/index.html','text/html; charset=utf-8'],'/main.mjs':['public/main.mjs','text/javascript; charset=utf-8'],'/terrain.mjs':['public/terrain.mjs','text/javascript; charset=utf-8'],'/scenery.mjs':['public/scenery.mjs','text/javascript; charset=utf-8'],'/style.css':['public/style.css','text/css; charset=utf-8'],'/vendor/Sky.js':['node_modules/three/examples/jsm/objects/Sky.js','text/javascript; charset=utf-8'],'/assets/island-art.jpg':['public/assets/island-art.jpg','image/jpeg'],'/assets/ground-diff.jpg':['public/assets/ground-diff.jpg','image/jpeg'],'/assets/ground-normal.jpg':['public/assets/ground-normal.jpg','image/jpeg'],'/assets/ground-rough.jpg':['public/assets/ground-rough.jpg','image/jpeg'],'/vendor/three.module.js':['node_modules/three/build/three.module.js','text/javascript; charset=utf-8'],'/vendor/three.core.js':['node_modules/three/build/three.core.js','text/javascript; charset=utf-8']};
// The anonymous map renderer is also served by the main origin. The standalone
// companion remains unframeable and read-only.
for(const [url,[file,type]] of groundMapAssets){if(url!=='/'&&!Object.hasOwn(routes,url))routes[url]=['public/'+file,type+'; charset=utf-8'];}
routes['/ground-overlay.mjs']=['public/ground-overlay.mjs','text/javascript; charset=utf-8'];
routes['/mission-avatar.svg']=['public/mission-avatar.svg','image/svg+xml'];
routes['/mission-avatar.png']=['public/mission-avatar.png','image/png'];
routes['/mission-avatar.jpg']=['public/mission-avatar.jpg','image/jpeg'];
routes['/mission-ui.mjs']=['public/mission-ui.mjs','text/javascript; charset=utf-8'];
routes['/scene-build.mjs']=['public/scene-build.mjs','text/javascript; charset=utf-8'];
routes['/scene-build-worker.mjs']=['public/scene-build-worker.mjs','text/javascript; charset=utf-8'];
routes['/render-profiler.mjs']=['public/render-profiler.mjs','text/javascript; charset=utf-8'];
routes['/link-artifacts.mjs']=['public/link-artifacts.mjs','text/javascript; charset=utf-8'];
routes['/game-video-quality.mjs']=['public/game-video-quality.mjs','text/javascript; charset=utf-8'];
routes['/video-preflight.mjs']=['public/video-preflight.mjs','text/javascript; charset=utf-8'];
routes['/hardware-acceleration.html']=['public/hardware-acceleration.html','text/html; charset=utf-8'];
routes['/menu-media.mjs']=['public/menu-media.mjs','text/javascript; charset=utf-8'];
routes['/building-assets.mjs']=['public/building-assets.mjs','text/javascript; charset=utf-8'];
routes['/street-art.mjs']=['public/street-art.mjs','text/javascript; charset=utf-8'];
routes['/yard-art.mjs']=['public/yard-art.mjs','text/javascript; charset=utf-8'];
routes['/village-visual.mjs']=['public/village-visual.mjs','text/javascript; charset=utf-8'];
routes['/road-art.mjs']=['public/road-art.mjs','text/javascript; charset=utf-8'];
routes['/vehicle-art.mjs']=['public/vehicle-art.mjs','text/javascript; charset=utf-8'];
routes['/ambient-traffic.mjs']=['public/ambient-traffic.mjs','text/javascript; charset=utf-8'];
routes['/village-original-art.mjs']=['public/village-original-art.mjs','text/javascript; charset=utf-8'];
routes['/settlement-art.mjs']=['public/settlement-art.mjs','text/javascript; charset=utf-8'];
routes['/settlement-catalog.mjs']=['public/settlement-catalog.mjs','text/javascript; charset=utf-8'];
routes['/building-proxy.mjs']=['public/building-proxy.mjs','text/javascript; charset=utf-8'];
routes['/village-life.mjs']=['public/village-life.mjs','text/javascript; charset=utf-8'];
routes['/life-textures.mjs']=['public/life-textures.mjs','text/javascript; charset=utf-8'];
routes['/avatars.mjs']=['public/avatars.mjs','text/javascript; charset=utf-8'];
routes['/placement.mjs']=['public/placement.mjs','text/javascript; charset=utf-8'];
for(const name of ['engine.mjs','link.mjs','jsbsim.mjs','jsbsim.wasm','COPYING','MODEL-LICENSE']){
 const type=name.endsWith('.wasm')?'application/wasm':name.endsWith('.mjs')?'text/javascript; charset=utf-8':'text/plain';
 routes['/fdm/'+name]=['public/fdm/'+name,type];
}
routes['/sky-assets.js']=['public/sky-assets.js','text/javascript; charset=utf-8'];
for(const name of ['share.json','notices.json'])routes['/preload/'+name]=['public/preload/'+name,'application/json; charset=utf-8'];
for(const name of ['catalog.js','parts.js','update-store.js','welcome.js'])routes['/preload/'+name]=['public/preload/'+name,'text/javascript; charset=utf-8'];
routes['/weather.mjs']=['weather.mjs','text/javascript; charset=utf-8'];
routes['/wind.mjs']=['public/wind.mjs','text/javascript; charset=utf-8'];
routes['/summer-surfaces.mjs']=['public/summer-surfaces.mjs','text/javascript; charset=utf-8'];
routes['/walk-grass.mjs']=['public/walk-grass.mjs','text/javascript; charset=utf-8'];
routes['/street-contact.mjs']=['public/street-contact.mjs','text/javascript; charset=utf-8'];
routes['/ground-areas.mjs']=['public/ground-areas.mjs','text/javascript; charset=utf-8'];
routes['/kit-footprints.mjs']=['public/kit-footprints.mjs','text/javascript; charset=utf-8'];
routes['/walk-output.mjs']=['public/walk-output.mjs','text/javascript; charset=utf-8'];
routes['/walk-sky.mjs']=['public/walk-sky.mjs','text/javascript; charset=utf-8'];
routes['/crash-fx.mjs']=['public/crash-fx.mjs','text/javascript; charset=utf-8'];
routes['/crash-render-depth.mjs']=['public/crash-render-depth.mjs','text/javascript; charset=utf-8'];
routes['/structure.mjs']=['public/structure.mjs','text/javascript; charset=utf-8'];
routes['/destruction.mjs']=['public/destruction.mjs','text/javascript; charset=utf-8'];
routes['/fracture.mjs']=['public/fracture.mjs','text/javascript; charset=utf-8'];
routes['/fracture-worker.mjs']=['public/fracture-worker.mjs','text/javascript; charset=utf-8'];
routes['/vendor/rapier.mjs']=['node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs','text/javascript; charset=utf-8'];
routes['/crash-sim.mjs']=['public/crash-sim.mjs','text/javascript; charset=utf-8'];
// --visit: the first-person walk opens at / (the flight menu moves to /fly). Both run in the same
// authoritative world: walkers and aircraft see each other.
if(visitMode){
 routes['/fly']=routes['/'];
 routes['/']=['public/visit.html','text/html; charset=utf-8'];
 routes['/visit']=routes['/'];
 routes['/visit.html']=routes['/'];
 routes['/visit.mjs']=['public/visit.mjs','text/javascript; charset=utf-8'];
 routes['/visit-motion.mjs']=['public/visit-motion.mjs','text/javascript; charset=utf-8'];
 routes['/visit.css']=['public/visit.css','text/css; charset=utf-8'];
}
routes['/art-inspector.html']=['public/art-inspector.html','text/html; charset=utf-8'];
routes['/vehicle-check.html']=['public/vehicle-check.html','text/html; charset=utf-8'];
routes['/art-inspector.mjs']=['public/art-inspector.mjs','text/javascript; charset=utf-8'];
routes['/building-credits.html']=['public/building-credits.html','text/html; charset=utf-8'];
for(const file of ['scenery-contact.mjs','flight-contact.mjs','contact-assets.mjs'])routes['/'+file]=[file,'text/javascript; charset=utf-8'];
function toPose(v){const a=v.pitch/2,b=-v.heading/2,c=-v.bank/2, s1=Math.sin(a),s2=Math.sin(b),s3=Math.sin(c),c1=Math.cos(a),c2=Math.cos(b),c3=Math.cos(c);return {...v,qx:s1*c2*c3+c1*s2*s3,qy:c1*s2*c3-s1*c2*s3,qz:c1*c2*s3-s1*s2*c3,qw:c1*c2*c3+s1*s2*s3};}
const save=db.prepare('UPDATE players SET x=?,y=?,z=?,qx=?,qy=?,qz=?,qw=? WHERE id=?');
function storePose(p,v){save.run(v.x,v.y,v.z,v.qx,v.qy,v.qz,v.qw,p.id);p=lookup.get(p.token);mark(p);return p;}
// Shared world time is advanced by the host, not by browser polling.
let stopping=false;
function endFlight(id,entry,message,reason='simulation_error'){if(flights.get(id)!==entry)return;recordTrail(entry.trail,entry.state,performance.now(),true);entry.ended=message;entry.endReason=reason;
 const spawn=spawnAfterGroundContact(reason,spawnPoint);
 if(spawn)save.run(spawn.x,spawn.y,spawn.z,spawn.qx,spawn.qy,spawn.qz,spawn.qw,id);
 live.delete(id);
 if(entry.replay){entry.replay=null}else fdm.call({op:'drop',id}).catch(()=>{});}
// Flight net v1 is opt-in per launch; old clients retain the original sequence-free path.
const netScopePattern=/^[a-f0-9]{32}$/;
const recentFlightScopes=new Map();
function canLaunchScope(player,scope,now){
 if(!scope)return true;
 for(const [key,until] of recentFlightScopes){if(until>now)break;recentFlightScopes.delete(key);}
 return !recentFlightScopes.has(player+':'+scope);
}
function rememberFlightScope(player,scope,now){
 if(!scope)return;
 recentFlightScopes.set(player+':'+scope,now+180000);
 if(recentFlightScopes.size>2048)recentFlightScopes.delete(recentFlightScopes.keys().next().value);
}
function sameNetworkOwner(entry,body){
 return typeof entry?.netScope==='string'&&entry.netScope===body?.flightNetScope;
}
function stopMatchesNetwork(entry,body){
 if(!entry)return true;
 if(entry.netScope)return sameNetworkOwner(entry,body)&&body.flightNetId===entry.checkinFlightId;
 if(body?.flightNetId!==undefined)return entry.netV===1&&body.flightNetId===entry.checkinFlightId;
 return true;
}
function flightConflict(res,code='flight_scope_conflict'){
 return json(res,409,{code,error:'This flight belongs to another launch or browser tab.'});
}
function activeFlightReply(entry,p,seq,recover=false){
 const state=entry.state;
 return {state,...netSnapshot(entry,seq),...(recover?{recover:{id:entry.checkinFlightId,ack:entry.netInputSeq??0}}:{}),
  hostChange:teams.hostChange(p.id),peers:active(),walkers:walkersPublic(),weather:entry.weather,
  ambient:ambient.snapshot(state.x,state.z),...crashState(-1,-1)};
}
function launchReply(entry,p){
 const state=entry.state,weather=entry.weather;
 return {state,...(entry.replay?{protocol,start:entry.replay.start}:{}),...(entry.netV===1?{net:{version:1,id:entry.checkinFlightId,scope:entry.netScope,ack:entry.netInputSeq??0}}:{}),
  station:stations.get(p.id),team:teams.get(p.id),peers:active(),walkers:walkersPublic(),weather,ambient:ambient.snapshot(state.x,state.z)};
}

function netApplyInput(entry,body,controls,now){
 if(entry.netV===1&&body.inputSeq<=(entry.netInputSeq??0))return false;
 if(entry.netV===1)entry.netInputSeq=body.inputSeq;
 if(body.osd!==undefined)entry.osd=normalizeHudShare(body.osd);

 entry.contact=entry.inputAt=now;
 entry.controls={aileron:controls.aileron,elevator:controls.elevator,rudder:controls.rudder,throttle:controls.throttle};
 return true;
}
function netSnapshot(entry,seq){
 return entry.netV===1?{net:{seq,ack:entry.netInputSeq??0,at:entry.netStateAt,now:performance.now()}}:{};
}
function exchange(credential,b,now){
 const candidate=lookup.get(credential);noteOnline(candidate);
 const window=maintenance.read();
 if(window&&Date.now()>=window.deadline)maintenanceState();
 const p=lookup.get(credential);
 if(!p)return [401,{code:'session_invalid',error:'会话已失效'}];
 const entry=flights.get(p.id);
 if(!entry||!stopMatchesNetwork(entry,b)||b.world!==world.revision)
  return [409,{code:'flight_scope_conflict',error:'飞行会话已变更'}];
 if(entry.ended)return [409,{code:'flight_ended',reason:entry.endReason,error:entry.ended,
  ...(isCrash(entry.endReason)?{lastState:entry.state,contact:entry.contactKind}:{})}];
 const r=entry.replay;
 if(!r||entry.initializing||!Number.isSafeInteger(b.inputSeq)||b.inputSeq<1||
    !enqueue(r,b.first,b.rows,now))return [400,{error:'无效的飞行输入'}];
 if(entry.held&&r.received){entry.inputAt=now;entry.held=false;missionSortie=true;teams.launched(p.id,entry.teamStart)}
 if(b.inputSeq>entry.netInputSeq){
  if(b.osd!==undefined)entry.osd=normalizeHudShare(b.osd);
  entry.netInputSeq=b.inputSeq;
 }
 entry.contact=now;
 const {x,y,z,pitch,bank,heading}=entry.state;
 // Avoid retransmitting car lists with every control acknowledgement.
 let traffic;
 if(now>=(r.trafficAt??0)){
  traffic=ambient.snapshot(x,z,Number.isSafeInteger(b.ambientSeq)?b.ambientSeq:-1);
  r.trafficAt=now+400;
 }
 return [200,{hudVersion:b.hudVersion,net:{ack:r.received,frame:r.applied},state:{x,y,z,pitch,bank,heading},
  hostChange:teams.hostChange(p.id),peers:active().filter(peer=>peer.id!==p.id),walkers:walkersPublic(),
  ambient:traffic,
  ...crashState(b.crashSeq,b.damageSeq)}];
}
function tickFlights(){
 if(stopping)return;const now=performance.now();
 for(const [id,entry] of flights){
  if(now-entry.contact>timeout){stopPlayer(id);continue}
  if(entry.busy||entry.ended||!entry.state||entry.held)continue;
  if(entry.replay&&now-entry.inputAt>=flightRecoveryMs){endFlight(id,entry,'同步超时','sync_timeout');continue}
  entry.busy=true;
  advance(id,entry,now).catch(e=>{if(!stopping)endFlight(id,entry,e.message)}).finally(()=>{entry.busy=false});
 }
}
async function advance(id,entry,now){
 // Sweep each <=50 ms segment even when catching up after loss.
 const r=entry.replay;
 for(let i=0;i<(r?4:1);i++){
   let raw,ticks,weather,batch;
   if(r){
    batch=consume(r,now);if(!batch)return;
    raw=batch.state;ticks=batch.count*2;weather=batch.weather;
    entry.last=r.origin+(r.applied+batch.count)*1000/60;
   }else{
    ticks=Math.min(24,Math.floor((now-entry.last)*.12+1e-7));if(ticks<1)return;
    entry.last+=ticks/.12;if(now-entry.last>200)entry.last=now;
    const controls=now-entry.inputAt>(entry.netV===1?1100:250)?{aileron:0,elevator:0,rudder:0,throttle:entry.controls.throttle}:entry.controls;
    weather=currentWeather();raw=await fdm.call({op:'step',id,controls,ticks,weather});
   }
   if(stopping||flights.get(id)!==entry)return;const v=toPose(raw);const prev=entry.state;
   const ground=elevation(world,v.x,v.z);
   let reason=gameEnd(v,contains(world,v.x,v.z),ground);
   if(contacts&&(!reason||reason==='ground_contact')){
    const from=entry.state,clearance=Math.min(from.y-elevation(world,from.x,from.z),v.y-ground);
    // Avoid work in cruise. Prebuild the local index before low passes.
    if(clearance<150&&now-(entry.warmed??-Infinity)>1500){entry.warmed=now;contacts.warm(from);}
    if(clearance<90){
     const cars=ambient.contactCars(from,v,now-ticks/.12,now);
     const hit=await contacts.step(from,v,cars);
     if(stopping||flights.get(id)!==entry)return;
     if(hit){
      entry.state=hit.state;entry.contactKind=hit.kind;
      reason=hit.kind==='terrain'?'ground_contact':'scenery_contact';
     }
    }
   }
   if(reason){
    if(isCrash(reason)&&prev){
     // Impact velocity from the last step; the point is the contact (scenery) or the ground crossing.
     const dt=Math.max(1,ticks)/120,vel={vx:(v.x-prev.x)/dt,vy:(v.y-prev.y)/dt,vz:(v.z-prev.z)/dt};
     const p=entry.contactKind?entry.state:groundImpact(prev,v,(x,z)=>elevation(world,x,z));
     crashes.record({x:p.x,y:p.y,z:p.z,...vel,kind:entry.contactKind||'terrain'}).catch(e=>console.warn('Crash record:',e.message));
    }
    endFlight(id,entry,gameEndMessage[reason],reason);return}
   if(r){r.applied+=batch.count;entry.inputAt=now;}
   entry.state=v;entry.netStateAt=entry.last;entry.weather=weather;recordTrail(entry.trail,v,entry.netStateAt);storePose(entry.player,v);
   try{if(now-entry.contact<=MISSION_PILOT_TTL)missions.observe(entry.missionScope,id,v,undefined,entry.checkinFlightId);}catch(e){console.warn('Mission settlement:',e.message);}

 }
}
const flightTimer=setInterval(tickFlights,50);flightTimer.unref();
// Bounded, ephemeral pedestrian presence: shared traffic, and visible to aircraft and other walkers.
// The secret id authenticates a walker's updates; others only ever see its public id.
const visitors=new Map(),VISITOR_TTL=10000;
const walkersPublic=(except=null)=>{const now=performance.now(),out=[];for(const [id,v] of visitors){if(now-v.at>VISITOR_TTL){visitors.delete(id);continue;}if(id!==except)out.push({id:'w-'+v.pub,x:v.x,y:v.y,z:v.z,yaw:v.yaw,speed:v.speed,color:v.color});}return out;};
const ambientTimer=setInterval(()=>{
 if(stopping)return;
 try{const now=performance.now(),players=[];
  for(const entry of flights.values())if(!entry.ended&&!entry.initializing&&entry.state&&now-entry.contact<15000)players.push(entry.state);
  for(const [id,v] of visitors){if(now-v.at>VISITOR_TTL)visitors.delete(id);else players.push(v);}
  ambient.advance(players,now);
 }catch(e){console.warn('Ambient scenery:',e.message);}
},AMBIENT_TICK_MS);ambientTimer.unref();
// Ground-station requests relay only a read-only spectator selection.
const watchIntents=new Map();
function watchFleet(viewer){
 if(activeTeamFlight(viewer))return [];
 return teams.peers(viewer).flatMap(id=>{
  const f=activeTeamFlight(id);
  return f?.state&&!f.held&&!f.initializing?[{id,f}]:[];
 });
}
function readWatchIntent(id){
 const w=watchIntents.get(id);
 if(!w||w.until<Date.now()||!teams.has(id)){watchIntents.delete(id);return null;}
 return {key:w.key,pilot:w.pilot};
}
function queueWatch(id,pilot){
 if(typeof pilot!=='string'||!watchFleet(id).some(p=>p.id===pilot))return false;
 const now=Date.now();
 for(const [key,w] of watchIntents)if(w.until<now)watchIntents.delete(key);
 if(watchIntents.size>=512&&!watchIntents.has(id))return false;
 watchIntents.set(id,{pilot,key:randomBytes(8).toString('hex'),until:now+60000});return true;
}
// Custom game ports (e.g. tests) opt in explicitly with SKY_GROUND_PORT.
const groundPort=Number(process.env.SKY_GROUND_PORT??(process.env.PORT?0:5181));
const groundHost=process.env.SKY_GROUND_HOST||process.env.HOST||'127.0.0.1';
const groundUrl=process.env.SKY_GROUND_URL||null;
const groundCookieOptions={secure:process.env.NODE_ENV==='production'||/^https:\/\//i.test(groundUrl||''),domain:process.env.SKY_GROUND_COOKIE_DOMAIN||null};
const mapBundle=groundMapBundle(root,clientDist);
function readVisualClock(){
 try{clockConfig=readClock(clockPath);}catch(e){console.warn('World clock: '+e.message);}
 return {epochMs:clockEpoch(clockConfig),rate:clockRate(clockConfig),mode:clockConfig.mode,visualWeather:'clear'};
}
const groundStation=makeGroundStation({root,world,bundle:mapBundle,readVisualClock,port:Number.isInteger(groundPort)&&groundPort>0&&groundPort<=65535?groundPort:0,host:groundHost,publicUrl:groundUrl,cookieOptions:groundCookieOptions,readMissions:id=>missions.snapshot(missionViewer(id)),readMissionPresentation:missionPresentation,status:maintenanceState,readSites:()=>missions.sites,requestWatch:queueWatch,readFlight(id,query){
 return {...groundSnapshot({flights,stations,id,query,now:performance.now(),timeout,elevation:(x,z)=>elevation(world,x,z)}),
  watchable:watchFleet(id).map(({id})=>id)};
}});
// On incidental disconnect, expire membership and stop only this player.
const teamPresenceTimer=setInterval(()=>{
 try{
  const gone=presence.expired(teams.members(),id=>playerById.get(id)?.token??null);
  if(!gone.length)return;
  teams.disconnect(gone);
  for(const id of gone){presence.forget(id);stopPlayer(id);watchIntents.delete(id);groundStation.revokePlayer(id);}
 }catch(e){console.warn('Team presence:',e.message);}
},2000);teamPresenceTimer.unref();
const launcher=clientUpdate(root,routes,clientDist,visitMode?'/fly':'/');
const server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://local').pathname;
 if(path.startsWith('/api/')&&req.headers.authorization)noteOnline(lookup.get(bearer(req)));
 const window=path.startsWith('/api/')?maintenance.read():null;
 if(window&&Date.now()>=window.deadline)maintenanceState();
 if(['GET','HEAD'].includes(req.method)&&['/favicon.ico','/favicon.svg'].includes(path)){
  const icon=readFileSync(resolve(root,'public/favicon.svg'));
  res.writeHead(200,{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'no-cache',
   'X-Content-Type-Options':'nosniff','Content-Length':icon.length});
  return res.end(req.method==='HEAD'?undefined:icon);
 }
 if(req.method==='GET'&&path==='/api/server-status')return json(res,200,maintenanceState(true));
 if(req.method==='POST'&&maintenanceEntryRoutes.has(path)&&maintenance.read(true))
  return json(res,503,{code:'server_maintenance',error:'服务器维护中，请稍后再试。'});
 if(path.startsWith('/api/')&&!['/api/health','/api/account','/api/account/login','/api/account/logout','/api/account/register','/api/account/continue'].includes(path)&&req.headers['x-sky-world']&&req.headers['x-sky-world']!==world.revision)return json(res,409,{error:'World changed. Reload the page.'});
 if(req.method==='GET'&&path.startsWith('/world-assets/')){const f=allowedAsset(root,world,path);if(!f)return json(res,404,{error:'unknown map asset'});const ext=f.split('.').at(-1).toLowerCase();const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'};res.writeHead(200,{'Content-Type':types[ext],'Content-Length':statSync(f).size,'Cache-Control':'no-store'});return createReadStream(f).pipe(res);}
 if(mapBundle.serve(req,res,path)||launcher.serve(req,res,path))return;
 if(req.method==='GET'&&path==='/team-map/'){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
   'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
   'Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"});
  return res.end(mapBundle.document);
 }
 if(req.method==='GET'&&path==='/api/team/map')return json(res,200,{world,sites:missions.sites});
 if(req.method==='GET'&&path==='/api/clock'){res.setHeader('Cache-Control','no-store');return json(res,200,readVisualClock());}
 if(req.method==='GET'&&path==='/api/presentation')return json(res,200,readPresentation());
 if(req.method==='GET'&&path==='/api/health')return json(res,200,{ok:true,world,weather:currentWeather(),externalViewAllowed:visitMode});
 if(req.method==='GET'&&path==='/api/ground-station/info')return json(res,200,groundStation.info());
 if(req.method==='POST'&&path==='/api/ground-station/pair'){
  const p=lookup.get(bearer(req));if(!p)return invalidSession(res,bearer(req));
  const info=groundStation.info();if(!info.enabled)return json(res,503,{error:'ground station unavailable'});
  const code=groundStation.issue(p.id);return code?json(res,200,{...info,code}):json(res,429,{error:'pairing capacity'});
 }
 // Visit mode only: set off a crash explosion where the walker is looking (B key), to see how the blast
 // reacts to its surroundings without flying into them. The look ray is swept through the same scenery
 // index as aircraft contact.
 if(visitMode&&req.method==='POST'&&path==='/api/visit/boom'){
  const b=await readBody(req),v=visitors.get(b?.id),now=performance.now();
  if(!v)return json(res,404,{error:'Unknown visitor'});
  if(now-(v.boomAt??-Infinity)<2500)return json(res,429,{error:'Too soon'});
  const e=[b.x,b.y,b.z,b.dx,b.dy,b.dz];if(!e.every(Number.isFinite)||!contacts)return json(res,400,{error:'Invalid look ray'});
  const n=Math.hypot(b.dx,b.dy,b.dz)||1,d={x:b.dx/n,y:b.dy/n,z:b.dz/n};
  if(Math.hypot(b.x-v.x,b.z-v.z)>20)return json(res,400,{error:'Eye away from visitor'});
  v.boomAt=now;
  const from={x:b.x+d.x*4,y:b.y+d.y*4,z:b.z+d.z*4,qx:0,qy:0,qz:0,qw:1},to={x:b.x+d.x*420,y:b.y+d.y*420,z:b.z+d.z*420,qx:0,qy:0,qz:0,qw:1};
  let hit=null;try{hit=await contacts.step(from,to,[]);}catch(err){return json(res,503,{error:err.message});}
  if(!hit)return json(res,200,{hit:false});
  const p=hit.state,speed=55,ev=await crashes.record({x:p.x,y:p.y,z:p.z,vx:d.x*speed,vy:Math.min(-8,d.y*speed),vz:d.z*speed,kind:hit.kind});
  return json(res,200,{hit:true,kind:hit.kind,distance:Math.round(Math.hypot(p.x-b.x,p.y-b.y,p.z-b.z)),seq:ev?.seq??null});
 }
 if(visitMode&&req.method==='POST'&&path==='/api/visit/ambient'){
  const b=await readBody(req),now=performance.now();
  if(typeof b?.id!=='string'||!(/^[a-f0-9]{32}$/).test(b.id)||!Number.isFinite(b.x)||!Number.isFinite(b.z)||!contains(world,b.x,b.z))return json(res,400,{error:'Invalid visitor position'});
  for(const [id,v] of visitors)if(now-v.at>VISITOR_TTL)visitors.delete(id);
  const old=visitors.get(b.id);
  if(!old&&visitors.size>=32)return json(res,429,{error:'Visitor capacity'});
  // Feet stay within a few metres of the ground; speed and heading are presentation only.
  const ground=elevation(world,b.x,b.z),y=Number.isFinite(b.y)?Math.max(ground-1,Math.min(ground+12,b.y)):ground;
  const yaw=Number.isFinite(b.yaw)?b.yaw:0,speed=Number.isFinite(b.speed)?Math.max(0,Math.min(8,b.speed)):0;
  if(!old)visitors.set(b.id,{pub:randomBytes(4).toString('hex'),color:colorList[randomBytes(1)[0]%colorList.length],x:b.x,y,z:b.z,yaw,speed,at:now});
  else if(now-old.at>=100)Object.assign(old,{x:b.x,y,z:b.z,yaw,speed,at:now});
  return json(res,200,{ambient:ambient.snapshot(b.x,b.z,Number.isSafeInteger(b.seq)?b.seq:-1),peers:active(),walkers:walkersPublic(b.id),weather:currentWeather(),...crashState(b.crashSeq,b.damageSeq)});
 }
 if(req.method==='GET'&&path==='/api/missions'){const p=lookup.get(bearer(req)),viewer=missionViewer(p?.id);if(p)missionOnline.set(p.id,performance.now());return json(res,200,{round:missions.snapshot(viewer),refresh:missions.refreshFor(viewer),presentation:missionPresentation()});}
 if(req.method==='GET'&&path==='/api/leaderboard'){const p=lookup.get(String(req.headers.authorization||'').replace(/^Bearer /,''));return json(res,200,missions.leaderboard(p?.id));}
 if(req.method==='GET'&&path==='/api/account'){const p=lookup.get(bearer(req));if(!p)return invalidSession(res,bearer(req));return json(res,200,{account:accounts.get(p.id),player:publicPlayer(p)});}
 if(req.method==='POST'&&(path==='/api/account/register'||path==='/api/account/login')){
  const b=await readBody(req),ip=req.socket.remoteAddress;
  try{
   let p;
   if(path.endsWith('/register')){
    const u=await accounts.prepare(b.username,b.password,ip);
    const supplied=bearer(req),guest=lookup.get(supplied);
     if(supplied&&!guest)return invalidSession(res,supplied);
    if(guest&&(accounts.get(guest.id)||flights.has(guest.id)))return json(res,409,{error:'请先退出飞行或当前账号'});
    db.exec('BEGIN IMMEDIATE');try{
     p=guest||newPlayer(u.name);accounts.attach(p.id,u);
     db.prepare('UPDATE players SET name=? WHERE id=?').run(u.name,p.id);db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
   }else{
    const a=await accounts.login(b.username,b.password,ip);p=playerById.get(a.id);if(!p)throw Error('账号不存在');
   }
   p=rotateAccountSession(p.id,path.endsWith('/login')?'replaced':'upgraded');
   if(!p)return invalidSession(res,'');
   stopPlayer(p.id);watchIntents.delete(p.id);groundStation.leaveBrowser(req,res,p.id);
   const token=p.token;
   groundStation.bindBrowser(req,res,p.id);return json(res,200,{token,account:accounts.get(p.id),player:publicPlayer(p)});
  }catch(e){return json(res,e.status||400,{error:e.message});}
 }
 if(req.method==='POST'&&path==='/api/account/continue'){
  const supplied=bearer(req),old=lookup.get(supplied);if(!old)return invalidSession(res,supplied);
  const account=accounts.get(old.id);if(!account)return json(res,403,{error:'请先登录账号。'});
  const p=rotateAccountSession(old.id,'replaced',supplied);if(!p)return invalidSession(res,supplied);
  stopPlayer(p.id);watchIntents.delete(p.id);groundStation.leaveBrowser(req,res,p.id);groundStation.bindBrowser(req,res,p.id);
  return json(res,200,{token:p.token,account,player:publicPlayer(p)});
 }
 if(req.method==='POST'&&path==='/api/account/logout'){
  const supplied=bearer(req),p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  if(!rotateAccountSession(p.id,'logout',supplied))return invalidSession(res,supplied);
  stopPlayer(p.id);groundStation.leaveBrowser(req,res,p.id);return json(res,200,{ok:true});
 }
 if(req.method==='POST'&&path==='/api/team/presence'){
  const supplied=bearer(req);let p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  const b=await readBody(req);p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  if(teams.has(p.id)&&!presence.update(p.id,supplied,b?.doc,b?.seq,b?.closing===true))
   return json(res,400,{error:'Invalid room presence'});
  return json(res,200,{ok:true});
 }
 if(req.method==='GET'&&path==='/api/team/spectate'){
  const p=lookup.get(bearer(req));if(!p)return invalidSession(res,bearer(req));
  const params=new URL(req.url,'http://local').searchParams;
  const requested=params.get('pilot'),fleet=watchFleet(p.id),intent=readWatchIntent(p.id);
  const target=fleet.find(item=>item.id===requested)??fleet[0];
  if(!target)return json(res,200,{pilot:null,watchIntent:intent,hostChange:teams.hostChange(p.id)});
  const f=target.f,v=f.state;
  const pose=Object.fromEntries(['x','y','z','qx','qy','qz','qw'].map(key=>[key,v[key]]));
  const seq=Number(params.get('ambientSeq')??-1);
  return json(res,200,{pilot:{id:target.id,name:f.player.name,pose,osd:f.osd??normalizeHudShare(),speed:Number.isFinite(v.speed)?v.speed:null},
   watchable:fleet.map(m=>m.id),hostChange:teams.hostChange(p.id),watchIntent:intent,
   peers:active(),walkers:walkersPublic(),weather:f.weather,
   ambient:ambient.snapshot(v.x,v.z,Number.isSafeInteger(seq)?seq:-1)});
 }
 if(path==='/api/team'&&['GET','POST'].includes(req.method)){
  const supplied=bearer(req);let p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  if(req.method==='GET')return json(res,200,{team:teams.get(p.id),watchIntent:readWatchIntent(p.id)});
  const b=await readBody(req);p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  const flight=flights.get(p.id);
  if(flight&&!flight.ended)return json(res,409,{error:'飞行中不能更换队伍'});
  try{
   if(b.action==='create')return json(res,200,{team:teams.create(p.id)});
   if(b.action==='join')return json(res,200,{team:teams.join(p.id,b.code)});
   if(b.action==='leave'){
    const before=teams.missionIdentity(p.id),team=teams.leave(p.id);
    if(before)try{missions.leave(before.scope,p.id,before.host);}catch(e){console.warn('Mission board leave:',e.message);}
    presence.forget(p.id);watchIntents.delete(p.id);return json(res,200,{team});
   }
   if(b.action==='spawn')return json(res,200,{team:teams.select(p.id,b.mode,b.x,b.z)});
   return json(res,400,{error:'未知队伍操作'});
  }catch(e){return json(res,e.status||500,{error:e.status?e.message:'队伍保存失败'});}
 }
 if(req.method==='POST'&&path==='/api/join'){
  const b=await readBody(req);let p=typeof b.token==='string'?lookup.get(b.token):null;
  if(!p){if(b.token)return invalidSession(res,b.token);p=newPlayer(String(b.name||'Pilot').trim().slice(0,24)||'Pilot');}
  // Identity preparation must not publish a phantom aircraft or choose a spawn.
  if(b.prepare===true){groundStation.bindBrowser(req,res,p.id);return json(res,200,{token:p.token,player:publicPlayer(p),team:teams.get(p.id)});}
  if(randomMode&&!flights.has(p.id)&&!teams.has(p.id)){const s=nextSpawn();db.prepare('UPDATE players SET x=?,y=?,z=?,qx=0,qy=0,qz=0,qw=1 WHERE id=?').run(s.x,s.y,s.z,p.id);p=lookup.get(p.token);stations.set(p.id,stationAt(s));}
  mark(p);groundStation.bindBrowser(req,res,p.id);return json(res,200,{token:p.token,player:publicPlayer(p),world,peers:active(),walkers:walkersPublic(),weather:currentWeather(),...crashState(-1,-1)});
 }
 if(req.method==='POST'&&path.startsWith('/api/civilian/')){
  const supplied=bearer(req);let p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  const b=await readBody(req),now=performance.now();p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  if(path==='/api/civilian/exit'){
   if(!stopMatchesNetwork(flights.get(p.id),b))return flightConflict(res);
   stopPlayer(p.id);
   return json(res,200,{team:teams.get(p.id)});
  }
  if(path==='/api/civilian/begin'){
   const scope=b.flightNetVersion===1&&typeof b.flightNetScope==='string'&&netScopePattern.test(b.flightNetScope)?b.flightNetScope:null;
   if(b.flightNetScope!==undefined&&!scope)return json(res,400,{code:'flight_scope_invalid',error:'Invalid flight launch scope.'});
   if(b.protocol===protocol&&Array.from(flights.values()).filter(f=>f.replay||f.initializing).length>=Number(process.env.SKY_SIM_LIMIT||64))
    return json(res,503,{error:'当前飞行人数已满，请稍后重试'});
   if(b.protocol!==undefined&&(b.protocol!==protocol||!scope))return json(res,400,{error:'请刷新页面后重新起飞'});
   const mode=b.mode??'solo';
   const activeEntry=activeTeamFlight(p.id);
   if(activeEntry){
    if(scope&&activeEntry.netScope===scope&&activeEntry.mode===mode){
     if(activeEntry.initializing||!activeEntry.state)return json(res,425,{code:'flight_net_preparing',error:'Flight is still preparing.'});
     return json(res,200,launchReply(activeEntry,p));
    }
    return json(res,409,{code:'flight_already_active',error:'已有进行中的飞行。'});
   }
   if(!canLaunchScope(p.id,scope,now))return json(res,409,{code:'flight_launch_expired',error:'This launch has already ended.'});
   if(mode!=='solo'&&mode!=='team')return json(res,400,{error:'无效的起飞方式。'});
   if(mode==='team'&&!teams.has(p.id))return json(res,409,{error:'队伍已解散或你已离队。'});
   if(mode==='solo'&&teams.has(p.id))return json(res,409,{error:'请先退出队伍，或在队伍内起飞。'});
   // hold: the client is still showing its takeoff film; keep the aircraft still until its first step.
   const checkinFlightId=randomBytes(12).toString('hex');
   rememberFlightScope(p.id,scope,now);
   const entry={trail:newTrail(checkinFlightId),checkinFlightId,mode,netScope:scope,netV:b.flightNetVersion===1?1:0,netInputSeq:0,busy:true,initializing:true,held:b.hold===true,last:now,contact:now,inputAt:now,player:p,controls:{aileron:0,elevator:0,rudder:0,throttle:.65}};flights.set(p.id,entry);
   try{
    const reset=b.reset||!contains(world,p.x,p.z),teamStart=mode==='team'?teams.flight(p.id):null;
    const s=teamStart?.start??(reset||randomMode?nextSpawn():p),{x,z}=s;
    entry.teamStart=teamStart;entry.missionScope=missionScope(p.id);entry.osd=normalizeHudShare(b.osd);watchIntents.delete(p.id);stations.set(p.id,stationAt(s));
    const y=Math.max(s.y,elevation(world,x,z)+100,350);
    const weather=currentWeather();
    if(b.protocol===protocol){
     entry.held=true;
     entry.replay=await makeReplay({x,y,z,seed:weatherSeed,time:Math.floor((now-weatherEpoch)/100)});
    }
    const v=entry.replay?.state??toPose(await fdm.call({op:'begin',id:p.id,x,y,z,weather}));
    if(!lookup.get(supplied))return invalidSession(res,supplied);if(flights.get(p.id)!==entry)return json(res,409,{error:'flight closed'});if(typeof b.name==='string'&&!accounts.get(p.id)){const name=b.name.trim().slice(0,24)||'Pilot';db.prepare('UPDATE players SET name=? WHERE id=?').run(name,p.id);p=lookup.get(p.token);entry.player=p;}storePose(p,v);entry.state=v;entry.netStateAt=performance.now();contacts?.warm(v);recordTrail(entry.trail,v,performance.now(),true);entry.weather=weather;entry.controls.throttle=v.power;entry.last=entry.contact=entry.inputAt=performance.now();entry.busy=false;entry.initializing=false;try{missions.rememberStation(entry.missionScope,p.id,stations.get(p.id));}catch(e){console.warn('Mission ground station:',e.message);}if(!entry.held){missionSortie=true;teams.launched(p.id,teamStart);}groundStation.bindBrowser(req,res,p.id);entry.groundRefreshAt=performance.now()+60000;return json(res,200,launchReply(entry,p));}catch(e){if(!lookup.get(supplied))return invalidSession(res,supplied);if(flights.get(p.id)===entry)flights.delete(p.id);return json(res,e.status??503,{error:e.message});}
  }
  if(path==='/api/civilian/step'){
   if(b.protocol===protocol){
    const [status,data]=exchange(supplied,b,now);
    if(status===200&&now>=flights.get(p.id).groundRefreshAt){
     groundStation.bindBrowser(req,res,p.id);flights.get(p.id).groundRefreshAt=now+60000;
    }
    return json(res,status,data);
   }
   if(flights.get(p.id)?.replay)return flightConflict(res);
   const entry=flights.get(p.id);
   const owns=sameNetworkOwner(entry,b);
   if(entry?.netScope&&!owns||entry?.netV===0&&b.flightNetId!==undefined||entry?.netV===1&&!entry.netScope&&b.flightNetId!==entry.checkinFlightId)
    return flightConflict(res);
   if(!entry||entry.initializing||!entry.state||entry.ended)
    return json(res,409,{code:entry?.ended?'flight_ended':'flight_unavailable',error:entry?.ended||'flight not ready',reason:entry?.endReason||'not_ready',
     ...(isCrash(entry?.endReason)&&entry.state?{lastState:entry.state,contact:entry.contactKind}: {})});
   if(entry.netV===1){
    if(!Number.isSafeInteger(b.inputSeq)||b.inputSeq<1||b.inputSeq>2147483647)return json(res,400,{code:'flight_sequence_invalid',error:'Invalid flight input sequence.'});
    if(owns&&(b.flightNetId!==entry.checkinFlightId||b.inputSeq<=(entry.netInputSeq??0)&&b.recover===true)){
     // Recovery is a read-only snapshot. Never actuate a packet stamped for a different generation.
     entry.contact=now;return json(res,200,activeFlightReply(entry,p,b.inputSeq,true));
    }
   }
   const c=b.controls;if(!c||!['aileron','elevator','rudder','throttle'].every(k=>typeof c[k]==='number'&&Number.isFinite(c[k])&&Math.abs(c[k])<=1)||c.throttle<0)return json(res,400,{error:'invalid controls'});
   if(entry.held){entry.held=false;entry.last=now;missionSortie=true;teams.launched(p.id,entry.teamStart);}
   netApplyInput(entry,b,c,now);
   if(now>=(entry.groundRefreshAt??0)){groundStation.bindBrowser(req,res,p.id);entry.groundRefreshAt=now+60000;}
   return json(res,200,{state:entry.state,...netSnapshot(entry,b.inputSeq),hostChange:teams.hostChange(p.id),peers:active(),walkers:walkersPublic(),weather:entry.weather,ambient:ambient.snapshot(entry.state.x,entry.state.z,Number.isSafeInteger(b.ambientSeq)?b.ambientSeq:-1),...crashState(b.crashSeq,b.damageSeq)});
  }
  return json(res,404,{error:'unknown civilian route'});
 }
 if(path==='/api/state' &&['GET','POST'].includes(req.method)){
  const supplied=bearer(req);let p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);
  if(req.method==='POST'){const b=await readBody(req);p=lookup.get(supplied);if(!p)return invalidSession(res,supplied);if(flights.has(p.id))return json(res,409,{error:'Civilian simulation owns position'});if(!valid(b))return json(res,400,{error:'invalid avatar state'});db.prepare('UPDATE players SET x=?,y=?,z=?,qx=?,qy=?,qz=?,qw=? WHERE id=?').run(b.x,b.y,b.z,b.qx,b.qy,b.qz,b.qw,p.id);p=lookup.get(p.token);}
  const entry=flights.get(p.id);if(entry)entry.contact=performance.now();if(!entry?.ended)mark(p);return json(res,200,{peers:active(),walkers:walkersPublic(),world,weather:currentWeather(),...crashState(Number(new URL(req.url,'http://local').searchParams.get('crashSeq')??-1),Number(new URL(req.url,'http://local').searchParams.get('damageSeq')??-1))});
 }
 if(req.method==='POST'&&path==='/api/leave'){
  const supplied=bearer(req),body=await readBody(req),p=lookup.get(supplied);
  if(!p)return invalidSession(res,supplied);
  if(!stopMatchesNetwork(flights.get(p.id),body))return flightConflict(res);
  stopPlayer(p.id);groundStation.leaveBrowser(req,res,p.id);return json(res,200,{ok:true,player:publicPlayer(lookup.get(p.token))});
 }
 // These resources are available only from the verified browser cache.
 if(path.startsWith('/assets/')||path.startsWith('/vendor/')||path.startsWith('/menu-media/')||
    path==='/fdm/jsbsim.mjs'||path==='/fdm/jsbsim.wasm')return json(res,404,{error:'Local resource required'});
 if(path==='/preload/'||path==='/preload/index.html'){
  res.writeHead(302,{Location:'/','Cache-Control':'no-store'});return res.end();
 }
 if(['/preload/background.webp','/preload/background-small.webp','/preload/notice-1.webp','/preload/notice-2.webp'].includes(path)&&req.method==='GET'){
  const file=resolve(root,'public'+path);
  if(!existsSync(file)){res.writeHead(204,{'Cache-Control':'no-store'});return res.end()}
  res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'no-cache'});
  return createReadStream(file).pipe(res);
 }
 if(req.method==='GET'&&routes[path]){const [rel,type]=routes[path],f=resolve(root,rel);
  if(clientDist&&/\.m?js$/.test(rel)){
   if(!Object.hasOwn(clientDist,rel))return json(res,404,{error:'Not in client build'});
   const data=clientDist[rel];
   res.writeHead(200,{'Content-Type':type,'Content-Length':Buffer.byteLength(data),'Cache-Control':'no-store'});
   return res.end(data);
  }
  if(!existsSync(f))return json(res,path.startsWith('/assets/')?404:503,{error:path.startsWith('/assets/')?'Optional art not installed':'Run npm install first'});res.writeHead(200,{'Content-Type':type,'Content-Length':statSync(f).size,'Cache-Control':'no-store'});return createReadStream(f).pipe(res);}
 json(res,404,{error:'not found'});
 }catch(e){console.error(e.message);if(!res.headersSent)json(res,400,{error:'invalid request'});else res.end();}});
const port=Number(process.env.PORT||5180),host=process.env.HOST||'127.0.0.1';server.listen(port,host,()=>console.log(visitMode?`Sky Arcade: first-person walk http://${host}:${port}  ·  flight http://${host}:${port}/fly`:`Sky Arcade: http://${host}:${port}`));
const closeSockets=attachFlightSocket(server,exchange);
const maintenanceTimer=setInterval(()=>{try{maintenanceState()}catch(error){console.warn('Maintenance:',error.message);}},350);
maintenanceTimer.unref();
function stop(){stopping=true;clearInterval(maintenanceTimer);closeSockets();groundStation.close();clearInterval(flightTimer);clearInterval(ambientTimer);clearInterval(teamPresenceTimer);clearInterval(missionTimer);contacts?.stop();fdm.stop();server.close(()=>{db.close();process.exit(0)});setTimeout(()=>process.exit(0),1500).unref();}process.on('SIGTERM',stop);process.on('SIGINT',stop);
