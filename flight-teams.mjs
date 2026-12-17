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
export function makeFlightTeams({load=()=>[],save=()=>{},chooseAnchor,makeCode,chooseSolo=chooseAnchor,selectPoint=()=>null,liveAnchor=()=>null,member=()=>null}){
 let records=load();if(!Array.isArray(records))throw Error('Invalid saved teams');
 // The launch plan is specific to this running world. Only membership and
 // host continuity survive a server restart; saved rooms cannot replay a stale plan.
 const choices=new Map(),previews=new Map();
 const find=id=>records.find(t=>t.members.includes(id));
 const leader=t=>t.members.includes(t.leader)&&t.leader?t.leader:t.members.find(Boolean);
 const roster=(t,id)=>t?.members.indexOf(id)??-1;
 const formationSlot=(t,id)=>(roster(t,id)-roster(t,leader(t))+TEAM_LIMIT)%TEAM_LIMIT;
 const plan=(t,id)=>choices.get(id)??{mode:id===leader(t)?'auto':'follow'};
 const offset=(anchor,slot)=>{
  if(!anchor||slot<0)return null;const [dx,dz]=SLOTS[slot];
  return {x:anchor.x+dx,y:anchor.y,z:anchor.z+dz};
 };
 function anchor(t){
  const host=leader(t),p=plan(t,host);
  return liveAnchor(host,t.code)??p.point??previews.get(t.code)??t.anchor;
 }
 function preview(t,id){
  const {mode,point}=plan(t,id),host=leader(t);
  if(id===host)return offset(anchor(t),formationSlot(t,id));
  if(mode==='follow')return offset(anchor(t),formationSlot(t,id));
  return point?{...point}:null;
 }
 function info(t,id){
  if(!t)return null;
  const host=leader(t);
  return {code:t.code,count:t.members.filter(Boolean).length,limit:TEAM_LIMIT,slot:roster(t,id)+1,
   anchor:{...anchor(t)},host:id===host,mode:plan(t,id).mode,spawn:preview(t,id),
   members:t.members.flatMap((p,slot)=>{
    if(!p)return [];
    const m=member(p)??{};
    return [{slot:slot+1,self:p===id,host:p===host,name:m.name??'队友',
     current:m.current??null,planned:m.current?null:preview(t,p)}];
   })};
 }
 function commit(next){save(next);records=next;}
 function get(id){return info(find(id),id);}
 function create(id){
  if(find(id))fail('请先退出当前队伍',409);
  if(records.length>=MAX_TEAMS)fail('队伍数量已达上限',429);
  const anchor=chooseAnchor();if(!anchor)fail('未找到可用的共同出生区域',409);
  let code;for(let i=0;i<16;i++){const c=makeCode();if(/^[A-Z0-9]{8}$/.test(c)&&!records.some(t=>t.code===c)){code=c;break;}}
  if(!code)fail('无法生成邀请码，请重试',503);
  const team={code,anchor,leader:id,members:[id,null,null,null]};commit([...records,team]);return info(team,id);
 }
 function join(id,code){
  code=String(code??'').trim().toUpperCase();
  if(!/^[A-Z0-9]{8}$/.test(code))fail('请输入八位队伍邀请码');
  const existing=find(id);if(existing){if(existing.code===code)return info(existing,id);fail('请先退出当前队伍',409);}
  const t=records.find(t=>t.code===code);if(!t)fail('队伍不存在或不属于当前地图',404);
  const slot=t.members.indexOf(null);if(slot<0)fail('队伍已满',409);
  const updated={...t,leader:leader(t),members:t.members.map((p,i)=>i===slot?id:p)};
  commit(records.map(v=>v===t?updated:v));return info(updated,id);
 }
 function leave(id){
  const t=find(id);if(!t)return null;
  const members=t.members.map(p=>p===id?null:p),host=leader(t),nextHost=host===id?members.find(Boolean):host;
  const updated={...t,leader:nextHost??null,members};
  commit(records.flatMap(v=>v!==t?[v]:nextHost?[updated]:[]));choices.delete(id);
  if(!nextHost)previews.delete(t.code);
  else if(host===id){
   // Promote the next occupied slot, keeping the other members in place.
   choices.delete(nextHost);previews.set(t.code,chooseAnchor()??t.anchor);
  }
  return null;
 }
 function select(id,mode,x,z){
  const t=find(id);if(!t)fail('你还没有加入队伍',409);
  const host=id===leader(t);
  if(!['auto','manual','follow'].includes(mode)||host&&mode==='follow')fail('无效的起飞方式');
  const point=mode==='manual'?selectPoint({x,z},host):null;
  if(mode==='manual'&&!point)fail(host?'此处无法容纳队伍，请往地图内侧选一点。':'此处不能作为起飞点，请重新选择。');
  choices.set(id,{mode,point});return info(t,id);
 }
 function flight(id){
  const t=find(id);if(!t)return null;
  const host=id===leader(t),p=plan(t,id),used=choices.get(id);
  const shared=host?(p.point??previews.get(t.code)??t.anchor):p.mode==='follow'?anchor(t):null;
  const start=shared?offset(shared,formationSlot(t,id)):p.point??chooseSolo();
  if(!start)fail('未找到可用起飞点，请重新选择。',409);
  return {code:t.code,shared,start,host,used};
 }
 function launched(id,f){
  const t=find(id);if(!t||!f||t.code!==f.code)return;
  // Manual locations are for one sortie. Automatic hosts get a fresh
  // common preview for the next sortie; active followers still use the
  // actual origin recorded on the host's current flight.
  if(f.used?.mode==='manual'&&choices.get(id)===f.used)choices.set(id,{mode:'auto'});
  if(f.host&&leader(t)===id)previews.set(t.code,chooseAnchor()??t.anchor);
 }
 return {get,create,join,leave,select,flight,launched,spawn:id=>{const t=find(id);return t?preview(t,id):null;}};
}
