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
export function makeFlightTeams({load=()=>[],save=()=>{},chooseAnchor,makeCode}){
 let records=load();if(!Array.isArray(records))throw Error('Invalid saved teams');
 const find=id=>records.find(t=>t.members.includes(id));
 const info=(t,id)=>t?{code:t.code,count:t.members.filter(Boolean).length,limit:TEAM_LIMIT,slot:t.members.indexOf(id)+1,anchor:{...t.anchor}}:null;
 function commit(next){save(next);records=next;}
 function get(id){return info(find(id),id);}
 function create(id){
  if(find(id))fail('请先退出当前队伍',409);
  if(records.length>=MAX_TEAMS)fail('队伍数量已达上限',429);
  const anchor=chooseAnchor();if(!anchor)fail('未找到可用的共同出生区域',409);
  let code;for(let i=0;i<16;i++){const c=makeCode();if(/^[A-Z0-9]{8}$/.test(c)&&!records.some(t=>t.code===c)){code=c;break;}}
  if(!code)fail('无法生成邀请码，请重试',503);
  const team={code,anchor,members:[id,null,null,null]};commit([...records,team]);return info(team,id);
 }
 function join(id,code){
  code=String(code??'').trim().toUpperCase();
  if(!/^[A-Z0-9]{8}$/.test(code))fail('请输入八位队伍邀请码');
  const existing=find(id);if(existing){if(existing.code===code)return info(existing,id);fail('请先退出当前队伍',409);}
  const t=records.find(t=>t.code===code);if(!t)fail('队伍不存在或不属于当前地图',404);
  const slot=t.members.indexOf(null);if(slot<0)fail('队伍已满',409);
  const updated={...t,members:t.members.map((p,i)=>i===slot?id:p)};
  commit(records.map(v=>v===t?updated:v));return info(updated,id);
 }
 function leave(id){
  const t=find(id);if(!t)return null;
  const updated={...t,members:t.members.map(p=>p===id?null:p)};
  commit(records.flatMap(v=>v!==t?[v]:updated.members.some(Boolean)?[updated]:[]));return null;
 }
 function spawn(id){
  const t=find(id);if(!t)return null;const [dx,dz]=SLOTS[t.members.indexOf(id)];
  return {x:t.anchor.x+dx,y:t.anchor.y,z:t.anchor.z+dz};
 }
 return {get,create,join,leave,spawn};
}
