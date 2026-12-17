// Cooperative lobby and fictional air-start positions, independent of flight physics.
export const TEAM_LIMIT=4,MAX_TEAMS=256;
const SLOTS=Object.freeze([[0,0],[0,35],[-24,35],[24,35]].map(Object.freeze));
const fail=(message,status=400)=>{const e=Error(message);e.status=status;throw e;};
export function teamAnchor(candidate,contains,elevation){
 if(!candidate||!['x','y','z'].every(k=>Number.isFinite(candidate[k])))return null;
 let y=Math.max(350,candidate.y);
 for(const [dx,dz] of SLOTS){
  const x=candidate.x+dx,z=candidate.z+dz;if(!contains(x,z))return null;
  const h=elevation(x,z);if(!Number.isFinite(h))return null;y=Math.max(y,h+100);
 }
 return {x:candidate.x,y,z:candidate.z};
}
export function makeFlightTeams({load=()=>[],save=()=>{},makeCode,makeMissionKey,selectPoint=()=>null,liveAnchor=()=>null,member=()=>null,chooseHost=n=>Math.floor(Math.random()*n)}){
 let records=load();if(!Array.isArray(records))throw Error('Invalid saved teams');
 // Membership and following preference are durable. A custom point is a draft
 // for one takeoff, and the last shared origin applies to this server run only.
 const drafts=new Map(),lastStarts=new Map();
 const find=id=>records.find(t=>t.members.includes(id));
 const leader=t=>t.leader&&t.members.includes(t.leader)?t.leader:t.members.find(Boolean);
 const roster=(t,id)=>t.members.indexOf(id);
 const formationSlot=(t,id)=>(roster(t,id)-roster(t,leader(t))+TEAM_LIMIT)%TEAM_LIMIT;
 const follows=(t,id)=>id!==leader(t)&&(t.follow??[]).includes(id);
 const offset=(p,slot)=>p?{x:p.x+SLOTS[slot][0],y:p.y,z:p.z+SLOTS[slot][1]}:null;
 const anchor=t=>liveAnchor(leader(t),t.code)??drafts.get(leader(t))??lastStarts.get(t.code)??null;
 const preview=(t,id)=>follows(t,id)?offset(anchor(t),formationSlot(t,id)):drafts.get(id)??null;
 function info(t,id){
  if(!t)return null;
  const host=leader(t);
  return {code:t.code,count:t.members.filter(Boolean).length,limit:TEAM_LIMIT,slot:roster(t,id)+1,
   anchor:anchor(t),host:id===host,hostChange:hostChange(t),mode:follows(t,id)?'follow':'manual',spawn:preview(t,id),
   members:t.members.flatMap((p,slot)=>{
    if(!p)return [];
    const m=member(p)??{};
    return [{id:p,slot:slot+1,self:p===id,host:p===host,name:m.name??'队友',
     current:m.current??null,planned:m.current?null:preview(t,p)}];
   })};
 }
 function hostChange(t){
  if(!t?.hostVersion)return null;
  const id=leader(t);return {key:t.code+':'+t.hostVersion,id,name:t.hostName??'队友'};
 }
 function commit(next){save(next);records=next;}
 function get(id){return info(find(id),id);}
 const missionScope=t=>'team:'+(t.missionKey??t.code);
 function missionIdentity(id){const t=find(id);return t?{scope:missionScope(t),host:leader(t)===id}:null;}
 function missionRooms(){return records.map(t=>({scope:missionScope(t),members:t.members.filter(Boolean).map(id=>({id,planned:preview(t,id)}))}));}
 function create(id){
  if(find(id))fail('请先退出当前队伍',409);
  if(records.length>=MAX_TEAMS)fail('队伍数量已达上限',429);
  let code;for(let i=0;i<16;i++){const c=makeCode();if(/^[A-Z0-9]{8}$/.test(c)&&!records.some(t=>t.code===c)){code=c;break;}}
  if(!code)fail('无法生成邀请码，请重试',503);
  const team={code,missionKey:makeMissionKey?.()??code,leader:id,members:[id,null,null,null],follow:[]};
  commit([...records,team]);return info(team,id);
 }
 function join(id,code){
  code=String(code??'').trim().toUpperCase();
  if(!/^[A-Z0-9]{8}$/.test(code))fail('请输入八位队伍邀请码');
  const existing=find(id);if(existing){if(existing.code===code)return info(existing,id);fail('请先退出当前队伍',409);}
  const t=records.find(t=>t.code===code);if(!t)fail('队伍不存在或已解散',404);
  const slot=t.members.indexOf(null);if(slot<0)fail('队伍已满',409);
  const updated={...t,leader:leader(t),members:t.members.map((p,i)=>i===slot?id:p)};
  commit(records.map(v=>v===t?updated:v));return info(updated,id);
 }
 function leave(id){
  const t=find(id);if(!t)return null;
  if(leader(t)===id){
   commit(records.filter(v=>v!==t));
   for(const p of t.members)if(p)drafts.delete(p);
   lastStarts.delete(t.code);
  }else{
   const updated={...t,leader:leader(t),members:t.members.map(p=>p===id?null:p),follow:(t.follow??[]).filter(p=>p!==id)};
   commit(records.map(v=>v===t?updated:v));drafts.delete(id);
  }
  return null;
 }
 function disconnect(ids){
  const absent=new Set(ids);
  if(!records.some(t=>t.members.some(p=>absent.has(p))))return;
  const changedHosts=[],ended=[];
  const next=records.flatMap(t=>{
   if(!t.members.some(p=>absent.has(p)))return [t];
   const members=t.members.map(p=>absent.has(p)?null:p),candidates=members.filter(Boolean);
   if(!candidates.length){ended.push(t.code);return [];}
   const old=leader(t),changed=absent.has(old);
   const host=changed?candidates[chooseHost(candidates.length)]:old;
   if(changed)changedHosts.push(t.code);
   return [{...t,members,leader:host,hostVersion:(t.hostVersion??0)+Number(changed),
    hostName:changed?(member(host)?.name??'队友'):t.hostName,
    follow:(t.follow??[]).filter(p=>!absent.has(p)&&p!==host)}];
  });
  commit(next);
  for(const id of absent)drafts.delete(id);
  for(const code of [...changedHosts,...ended])lastStarts.delete(code);
 }
 function select(id,mode,x,z){
  const t=find(id);if(!t)fail('你还没有加入队伍',409);
  const host=id===leader(t);
  if(!['manual','follow'].includes(mode)||host&&mode==='follow')fail('无效的起飞方式');
  const hasPoint=x!==undefined||z!==undefined;
  const point=mode==='manual'&&hasPoint?selectPoint({x,z},host):null;
  if(mode==='manual'&&hasPoint&&!point)fail(host?'此处无法容纳队伍，请往地图内侧选一点。':'此处不能作为起飞点，请重新选择。');
  let updated=t;
  if(follows(t,id)!==(mode==='follow')){
   const follow=(t.follow??[]).filter(p=>p!==id);if(mode==='follow')follow.push(id);
   updated={...t,leader:leader(t),follow};commit(records.map(v=>v===t?updated:v));
  }
  if(point)drafts.set(id,point);else if(mode==='follow')drafts.delete(id);
  return info(updated,id);
 }
 function flight(id){
  const t=find(id);if(!t)return null;
  const host=id===leader(t),follow=follows(t,id),draft=drafts.get(id);
  const shared=host?draft:follow?anchor(t):null;
  const start=follow?offset(shared,formationSlot(t,id)):draft;
  if(!start)fail(follow?'等待房主选择起飞点。':'请先在地图上选择起飞点。',409);
  return {code:t.code,shared,start,host,draft};
 }
 function launched(id,f){
  const t=find(id);if(!t||!f||t.code!==f.code)return;
  if(f.draft&&drafts.get(id)===f.draft)drafts.delete(id);
  if(f.host&&f.shared)lastStarts.set(t.code,f.shared);
 }
 return {get,has:id=>!!find(id),peers:id=>find(id)?.members.filter(p=>p&&p!==id)??[],
  members:()=>records.flatMap(t=>t.members.filter(Boolean)),missionIdentity,missionRooms,
  hostChange:id=>hostChange(find(id)),disconnect,create,join,leave,select,flight,launched};
}
