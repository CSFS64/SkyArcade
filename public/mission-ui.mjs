// Account admission and mission UI run independently of flight control polling.
// Display only: the server still sorts by the full numeric rank and score.
export function formatRank(rank){return Number.isSafeInteger(rank)&&rank>0?(rank>999?'999+':String(rank).padStart(2,'0')):'—';}
const exitNoticeKey='sky.session.ended',missionNoticeKey='sky.mission.last-refresh';
export function sessionExitNotice(){try{return sessionStorage.getItem(exitNoticeKey)||'';}catch{return '';}}
const exitHint=cause=>cause==='session_maintenance'?'服务器维护，当前账号已自动下线。':cause==='session_replaced'?'此账号已在另一窗口或设备登录，你已退出。':'会话已失效，请重新登录。';
function setExitNotice(cause){try{if(cause)sessionStorage.setItem(exitNoticeKey,cause);else sessionStorage.removeItem(exitNoticeKey);}catch{}}

export function maintenanceMinute(state){
 if(state?.status!=='maintenance'||!Number.isFinite(state.deadline)||!Number.isFinite(state.serverTime))return 0;
 return Math.max(0,Math.min(5,Math.ceil((state.deadline-state.serverTime)/60000)));
}

export function makeMissionUI({api,getToken,setToken,isJoined,isFlying,isolated=false,onMode=()=>{},onLogout=()=>{},onLogoutError=()=>{},onSessionLoss=()=>{}}){
 const $=id=>document.getElementById(id);
 let account=null,authBusy=false,lastRefresh=null,noticeTimer=null,pollBusy=false,rankAt=0,initialized=false,mode='login',admitted=false,checkBusy=false,exitMessage='';
 let noticeKind='',queuedMission=null,maintenanceBusy=false,lastMaintenance=null;
 let resolveAdmission;const admission=new Promise(resolve=>{resolveAdmission=resolve;});
 const sessionKey=isolated?'sky.isolated.session':'sky.session',storage=()=>isolated?sessionStorage:localStorage;
 const saveToken=t=>{
  const prior=getToken();setToken(t);
  try{
   const s=storage();
   if(t){s.setItem(sessionKey,t);setExitNotice('');}
   else if(prior&&s.getItem(sessionKey)===prior)s.removeItem(sessionKey);
  }catch{}
 };
 function invalidateSession(cause,expected){
  if(!expected||expected!==getToken())return;
  saveToken(null);account=null;
  exitMessage=exitHint(cause);
  setExitNotice(cause);
  if(initialized)onSessionLoss();
 }
 async function checkSession(){
  if(!initialized||authBusy||checkBusy||!getToken())return;
  checkBusy=true;
  try{await api('/api/account');}catch{}finally{checkBusy=false;}
 }
 setInterval(checkSession,4000);
 addEventListener('focus',checkSession);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkSession();});
 addEventListener('storage',e=>{if(e.key===sessionKey&&e.newValue!==getToken())void checkSession();});
 function renderAccount(message){
  const registered=!!account,locked=authBusy||!initialized||admitted||isJoined();
  $('name').readOnly=registered;if(registered)$('name').value=account.username;
  $('accountInputs').hidden=registered;$('accountSaved').hidden=!registered;
  $('accountSavedName').textContent=account?.username??'';
  for(const id of ['accountLogin','accountRegister','accountGuest','accountContinue','accountLogout'])$(id).disabled=locked;
  $('accountUser').disabled=$('accountPassword').disabled=locked;
  $('flightLogout').hidden=!registered;$('flightLogout').disabled=authBusy||!initialized;
  $('accountStatus').textContent=message??(exitMessage||null)??(registered?'已登录':mode==='register'?'注册后即可参与世界任务与积分排名。':'登录后参与世界任务与积分排名。');
 }
 function setMode(next){mode=next;onMode(mode);$('accountLogin').textContent=mode==='register'?'注册并登录':'登录';$('accountRegister').textContent=mode==='register'?'返回登录':'创建账号';$('accountPassword').autocomplete=mode==='register'?'new-password':'current-password';$('accountPassword').value='';$('accountHint').hidden=mode!=='register';renderAccount();}
 function admit(){if(admitted)return;setExitNotice('');exitMessage='';admitted=true;renderAccount();resolveAdmission();}
 async function restore(){
  const notice=sessionExitNotice();
  if(notice){exitMessage=exitHint(notice);initialized=true;renderAccount();return;}
  let old;try{old=storage().getItem(sessionKey);}catch{}
  let message;
  if(old){
   setToken(old);
   try{const r=await api('/api/account');account=r.account;if(account)$('name').value=account.username;}
   catch(e){if(e.status===401){if(getToken()===old)invalidateSession(e.code??'session_invalid',old);}else{message='账号恢复失败，请重新登录。';saveToken(null);}}
  }
  initialized=true;renderAccount(message);
 }
 async function authenticate(){
  if(authBusy||admitted||isJoined()||!initialized)return;
  authBusy=true;exitMessage='';renderAccount('正在验证账号…');let error=null;
  try{
   const r=await api('/api/account/'+mode,{username:$('accountUser').value,password:$('accountPassword').value},mode==='register');
   saveToken(r.token);account=r.account;$('name').value=account.username;$('accountPassword').value='';admit();
  }catch(e){error=e.message;}finally{authBusy=false;renderAccount(error??undefined);}
 }
 $('accountForm').addEventListener('submit',e=>{e.preventDefault();void authenticate();});
 $('accountRegister').onclick=()=>{if(!authBusy&&!admitted&&initialized)setMode(mode==='login'?'register':'login');};
 $('accountGuest').onclick=()=>{if(!authBusy&&!admitted&&initialized&&!account)admit();};
 $('accountContinue').onclick=async()=>{
  if(authBusy||admitted||!initialized||!account)return;
  authBusy=true;renderAccount('正在确认会话…');let error;
  try{
   const r=await api('/api/account/continue',{});
   saveToken(r.token);account=r.account;admit();
  }catch(e){error=e.message;}
  finally{authBusy=false;renderAccount(error);}
 };
 async function logout(){
  if(authBusy||!initialized||!account)return;
  authBusy=true;renderAccount('正在退出登录…');let error;
  try{
   try{await api('/api/account/logout',{});}catch(e){if(e.status!==401)throw e;if(!getToken())return;}
   saveToken(null);account=null;$('name').value='玩家';$('accountUser').value='';$('accountPassword').value='';setMode('login');
   if(admitted){onLogout();return;}
  }catch(e){error=e.message;if(admitted)onLogoutError(error);}
  finally{authBusy=false;renderAccount(error);}
 }
 $('accountLogout').onclick=()=>logout();
 $('flightLogout').onclick=()=>logout();
 async function refreshRank(){
  try{const r=await api('/api/leaderboard');const rows=$('rankRows');rows.replaceChildren();
   for(const p of r.top){const row=document.createElement('div');row.className='rank-row';row.dataset.rank=String(p.rank);for(const v of [formatRank(p.rank),p.name,String(p.points)]){const a=document.createElement('span');a.textContent=v;row.append(a);}if(r.own?.id===p.id)row.classList.add('own');rows.append(row);}
   $('rankEmpty').hidden=r.top.length!==0;
   $('ownRankNumber').textContent=formatRank(r.own?.rank);$('ownRankName').textContent=r.own?'我的排名':'游客 · 未排名';$('ownRankPoints').textContent=r.own?String(r.own.points):'—';
  }catch{}
 }
 function hideNotice(){
  const box=$('missionNotice');clearTimeout(noticeTimer);
  if(typeof box.hidePopover==='function'&&box.matches(':popover-open'))box.hidePopover();
  box.removeAttribute('popover');box.hidden=true;noticeKind='';
  const next=queuedMission;queuedMission=null;if(next&&isFlying())showNotice(next);
 }
 function layerMaintenance(){
  const box=$('missionNotice');
  if(noticeKind!=='maintenance'||typeof box.showPopover!=='function')return;
  try{
   if(box.matches(':popover-open'))box.hidePopover();
   box.setAttribute('popover','manual');box.showPopover();
  }catch{box.removeAttribute('popover');}
 }
 function showNotice(p,kind='mission'){
  if(kind==='mission'&&noticeKind==='maintenance'){queuedMission=p;return;}
  clearTimeout(noticeTimer);noticeKind=kind;
  $('missionSpeaker').textContent=p.speaker;$('missionText').textContent=p.message;
  $('missionPortrait').src=p.avatar;$('missionNotice').hidden=false;
  if(kind==='maintenance')layerMaintenance();
  noticeTimer=setTimeout(hideNotice,p.durationMs);
 }
 async function pollMaintenance(){
  if(maintenanceBusy||!getToken())return;
  maintenanceBusy=true;
  try{
   const state=await api('/api/server-status');
   if(state.status==='online'){
    lastMaintenance=null;
    if(noticeKind==='maintenance')hideNotice();
    return;
   }
   const minute=maintenanceMinute(state);
   if(!minute||lastMaintenance?.deadline===state.deadline&&lastMaintenance.minute<=minute)return;
   lastMaintenance={deadline:state.deadline,minute};
   try{
    const previous=JSON.parse(sessionStorage.getItem('sky.maintenance.notice')||'null');
    if(previous?.deadline===state.deadline&&previous.minute<=minute)return;
    sessionStorage.setItem('sky.maintenance.notice',JSON.stringify(lastMaintenance));
   }catch{}
   showNotice({speaker:'服务器维护',message:'还有 '+minute+' 分钟自动下线，请尽快退出飞行。',avatar:'/favicon.svg',durationMs:7000},'maintenance');
  }catch{}finally{maintenanceBusy=false;}
 }
 setInterval(pollMaintenance,2000);
 addEventListener('focus',pollMaintenance);
 $('flightMenu')?.addEventListener('toggle',()=>{if($('flightMenu').open)layerMaintenance();});
 $('missionPortrait').addEventListener('error',()=>{if(!$('missionPortrait').src.endsWith('/mission-avatar.svg'))$('missionPortrait').src='/mission-avatar.svg';});
 async function poll(){
  if(pollBusy)return;pollBusy=true;
  try{const r=await api('/api/missions'),now=Date.now();
   const id=r.refresh?.id;
   if(typeof id==='string'&&id!==lastRefresh&&isFlying()){
    lastRefresh=id;let seen=false;
    try{seen=sessionStorage.getItem(missionNoticeKey)===id;sessionStorage.setItem(missionNoticeKey,id);}catch{}
    if(!seen&&r.presentation?.message)showNotice(r.presentation);
   }
   if(now-rankAt>5000){rankAt=now;void refreshRank();}
  }catch{}finally{pollBusy=false;}
 }
 return {restore,poll,renderAccount,refreshRank,invalidateSession,account:()=>account,ready:()=>initialized,busy:()=>authBusy,admitted:()=>admitted,waitForAdmission:()=>admission};
}


// The roster owns the only team takeoff button. Planning is a visual state
// within this page, so cancelling it never means leaving the team.
export function makeTeamMenu({api,getToken,prepare,showPage,inFlight,canLaunch,startFlight,startWatch,onWatchIntent,onHostChange,onTeamPresence}){
 const $=id=>document.getElementById(id),overlay=$('overlay'),panel=$('teamPanel'),map=$('teamMap'),pane=$('teamSpawn');
 const input=$('teamCode'),invite=$('teamInvite');
 const active=()=>!panel.hidden&&!overlay.hidden;
 const titles={home:'多人联机',join:'加入队伍',member:'我的队伍'};
 const groups={home:'teamChoices',join:'teamJoinForm',member:'teamRoster'};
 let team=null,view='home',planning=false,known=false,readError='',writing=false,reading=false,epoch=0;
 let mapReady=false,mapFailed=false,mapActive=null,hideMapTimer=null,rosterNote='',rosterError=false,rosterStale=false,noteTimer,mapTimer;
 const set=(id,text)=>{const el=$(id);if(el.textContent!==text)el.textContent=text;};
 const defaultRosterHint=()=>team&&team.count===team.limit?'队伍已满。':'把邀请码发给队友，就能加入这个队伍。';
 const coordinateText=()=>team?.spawn?'X '+Math.round(team.spawn.x)+' / Z '+Math.round(team.spawn.z):'';
 const hasMap=()=>active()&&!!team&&view==='member';
 const ready=()=>hasMap()&&planning&&!!team.spawn&&!writing&&!inFlight();
 function mapNotice(message='选择起飞点后起飞',error=false,ms=0){
  clearTimeout(mapTimer);set('teamMapStatus',message);$('teamMapStatus').dataset.error=String(error);
  if(ms)mapTimer=setTimeout(()=>mapNotice(),ms);
 }
 function rosterNotice(message='',error=false,ms=0,stale=false){
  clearTimeout(noteTimer);rosterNote=message;rosterError=error;rosterStale=stale;
  set('teamHint',rosterNote||defaultRosterHint());$('teamHint').dataset.error=String(rosterError);
  if(ms)noteTimer=setTimeout(()=>rosterNotice(),ms);
 }
 function pageNotice(message='',error=false){
  set('teamStatus',message);$('teamStatus').dataset.error=String(error);
 }
 function syncMap(){
  const roster=hasMap(),open=roster&&planning;
  if(!roster){
   clearTimeout(hideMapTimer);hideMapTimer=null;
   pane.hidden=true;pane.inert=true;pane.setAttribute('aria-hidden','true');pane.classList.remove('is-planning');delete overlay.dataset.teamView;
   syncMapActivity(false);return;
  }
  overlay.dataset.teamView='roster';
  pane.inert=!open;pane.setAttribute('aria-hidden',String(!open));
  if(open){
   clearTimeout(hideMapTimer);hideMapTimer=null;
   const paneWasClosed=!pane.classList.contains('is-planning');
   if(pane.hidden){pane.hidden=false;void pane.offsetWidth;}
   pane.classList.add('is-planning');
   if(!map.hasAttribute('src')||mapFailed&&paneWasClosed){mapReady=false;mapFailed=false;mapActive=null;map.src='/team-map/';}
  }else if(pane.classList.contains('is-planning')){
   pane.classList.remove('is-planning');
   if(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)pane.hidden=true;
   else hideMapTimer=setTimeout(()=>{hideMapTimer=null;pane.hidden=true;},300);
  }else if(hideMapTimer===null)pane.hidden=true;
  syncMapActivity(open);
 }
 function syncMapActivity(open){
  if(!mapReady||!open&&mapActive===false)return;
  mapActive=open;
  // Keep the same document and map tiles. Never leave old team markers in a hidden map.
  const markers=open?(team.members??[]).flatMap(m=>{
   const p=m.current??m.planned;
   return p?[{id:m.id,x:p.x,z:p.z,self:m.self,host:m.host,name:m.name,live:!!m.current}]:[];
  }):[];
  map.contentWindow?.postMessage({type:'sky-team-map:state',active:open,
   enabled:open&&!writing&&!inFlight()&&team.mode==='manual',canWatch:open&&!inFlight(),markers},location.origin);
 }
 function render(){
  set('teamSummary',!known?(readError?'未同步':'同步中…'):team?team.count+' / '+team.limit+' 人':'单飞');
  $('join').hidden=!!team;$('join').disabled=!known||!!team||writing||!canLaunch();
  if(!panel.hidden){
   // Keep focus and the controls in their initial positions as roster data changes.
   set('menuStage',titles[view]);
   for(const [step,id] of Object.entries(groups))$(id).hidden=!known||step!==view;
   const roster=known&&view==='member'&&!!team;
   $('teamPrepare').hidden=!roster;
   set('teamPrepare',planning?'取消准备':'准备');
   $('teamPrepare').setAttribute('aria-expanded',String(planning));
   $('teamLeave').hidden=!roster;
   set('teamLeave',team?.host?'解散队伍':'退出队伍');
   $('teamBack').hidden=roster;
   set('teamBack',view==='join'?'返回多人联机':'返回飞行准备');
   $('teamStatus').hidden=roster;
   $('teamRetry').hidden=known||!readError;
   for(const id of ['teamCreate','teamOpenJoin','teamJoin','teamPrepare','teamLeave','teamBack'])$(id).disabled=writing;
   input.readOnly=writing;
   if(!known)pageNotice(readError||'正在同步队伍…',!!readError);
   if(roster){
    set('teamCount',team.count+' / '+team.limit);
    set('teamSlot',team.slot+' 号位'+(team.host?' · 房主':''));
    if(invite.value!==team.code)invite.value=team.code;
    set('teamHint',rosterNote||defaultRosterHint());
    const coords=coordinateText();set('teamCoords',coords||'—');$('teamCoords').disabled=!coords;
    $('teamSpawnFollow').hidden=team.host;
    $('teamSpawnOptions').dataset.mode=team.mode;
    $('teamSpawnOptions').dataset.host=String(team.host);
    for(const [id,mode] of [['teamSpawnManual','manual'],['teamSpawnFollow','follow']]){
     $(id).disabled=writing;$(id).setAttribute('aria-pressed',String(team.mode===mode));
    }
    $('teamLaunch').disabled=!ready()||!canLaunch();
   }
  }
  syncMap();
 }
 function focus(id){if(active()&&!$(id).hidden)$(id).focus({preventScroll:true});}
 function navigate(next,focusId){
  view=next;
  pageNotice();input.removeAttribute('aria-invalid');
  render();if(focusId)focus(focusId);
 }
 function setPlanning(on){
  if(!hasMap()||writing)return;
  planning=!!on;
  mapNotice();render();
  if(!planning)focus('teamPrepare');
 }
 function back(){
  if(writing)return;
  if(view==='join'){navigate('home','teamOpenJoin');return;}
  if(view==='member'){if(planning)setPlanning(false);return;}
  showPage('flight');$('openTeamMenu').focus();
 }
 function sync(next,{leaving=false}={}){
  // A stale read must never overwrite a write or start the wrong room.
  epoch++;reading=false;
  const prior=team,changed=!known||prior?.code!==next?.code;
  team=next;known=true;readError='';
  if(team?.hostChange)onHostChange(team.hostChange,team.host);
  if(team&&changed)onTeamPresence();
  if(changed){
   planning=false;input.value='';rosterNotice();
   if(prior&&!team&&active()){
    showPage('flight');
    if(!leaving)set('message','队伍已解散或你已离队。现在是单人飞行。');
    return;
   }
   if(team&&overlay.dataset.page==='flight'&&!overlay.hidden){showPage('team');return;}
   if(!active()||team||view!=='join')navigate(team?'member':'home',team?'teamPrepare':'teamCreate');
   else render();
  }else render();
 }
 function errorText(e){
  if(e.status===401)return e.code==='session_replaced'?'此账号已在另一窗口或设备登录。':'会话已失效，请重新登录。';
  if(e.status===409&&e.message.startsWith('World changed'))return '地图已切换，请刷新页面。';
  return e.status&&e.status<500&&!e.message.startsWith('/')?e.message:'未能连接队伍服务，请重试。';
 }
 async function refresh(){
  if(reading||writing)return;
  if(!getToken()){sync(null);return;}
  const ticket=++epoch;
  reading=true;readError='';render();
  try{
   const r=await api('/api/team');
   if(ticket!==epoch)return;
   sync(r.team);
   if(rosterStale)rosterNotice();
   if(team&&active()&&r.watchIntent)onWatchIntent(r.watchIntent);
  }catch(e){
   if(ticket!==epoch)return;
   reading=false;readError=errorText(e);
   if(hasMap())rosterNotice(e.status===401||e.status===409?readError:'队伍位置暂未同步。',true,0,true);
   else if(!active()&&overlay.dataset.page==='flight')set('message','未能核对队伍状态，请打开多人联机重试。');
   render();
  }
 }
 async function change(action,code=''){
  if(writing||!known||!active()||inFlight())return;
  if(({create:'home',join:'join',leave:'member'})[action]!==view)return;
  const wasHost=team?.host;
  epoch++;reading=false;writing=true;render();
  if(action==='leave')rosterNotice(wasHost?'正在解散队伍…':'正在退出队伍…');
  else pageNotice(action==='create'?'正在创建队伍…':'正在加入队伍…');
  try{
   await prepare();
   const r=await api('/api/team',{action,code});
   writing=false;sync(r.team,{leaving:action==='leave'});
   if(action==='leave')set('message',wasHost?'队伍已解散。':'已退出队伍。');
  }catch(e){
   writing=false;render();
   if(action==='leave')rosterNotice(errorText(e),true);
   else{pageNotice(errorText(e),true);if(action==='join'){focus('teamCode');input.select();}else focus('teamCreate');}
  }
 }
 async function selectSpawn(mode,point={}){
  if(writing||!hasMap()||!planning||inFlight())return;
  epoch++;reading=false;writing=true;render();mapNotice('正在保存起飞点…');
  try{
   const r=await api('/api/team',{action:'spawn',mode,x:point.x,z:point.z});
   writing=false;sync(r.team);
   mapNotice(mode==='follow'?(r.team?.spawn?'已选择跟随房主':'等待房主选择起飞点'):point.x===undefined?'在地图上选择起飞点':'起飞点已保存',false,2300);
  }catch(e){writing=false;render();mapNotice(errorText(e),true);}
 }
 addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==map.contentWindow)return;
  const d=e.data;
  if(d?.type==='sky-team-map:ready'){mapReady=true;mapActive=null;syncMap();return;}
  if(d?.type==='sky-team-map:load-error'){mapReady=false;mapFailed=true;return;}
  if(!hasMap()||!planning)return;
  if(d?.type==='sky-team-map:back')back();
  else if(d?.type==='sky-team-map:outside')mapNotice('请在地图范围内选择起飞点。',true);
  else if(d?.type==='sky-team-map:watch'&&!writing&&!inFlight()&&team.members.some(m=>m.id===d.pilot&&!m.self&&m.current))startWatch(d.pilot);
  else if(d?.type==='sky-team-map:pick'&&team.mode==='manual'&&Number.isFinite(d.x)&&Number.isFinite(d.z))void selectSpawn('manual',d);
 });
 $('teamPrepare').onclick=()=>setPlanning(!planning);
 $('teamLaunch').onclick=()=>{if(ready())startFlight('team');};
 $('teamSpawnManual').onclick=()=>selectSpawn('manual');
 $('teamSpawnFollow').onclick=()=>selectSpawn('follow');
 $('openTeamMenu').onclick=()=>showPage('team');
 $('teamCreate').onclick=()=>change('create');
 $('teamOpenJoin').onclick=()=>navigate('join','teamCode');
 $('teamLeave').onclick=()=>change('leave');
 $('teamBack').onclick=back;
 $('teamRetry').onclick=()=>{focus('teamBack');void refresh();};
 const normalize=value=>value.normalize('NFKC').replace(/\s+/g,'').toUpperCase();
 const valid=code=>/^[A-Z0-9]{8}$/.test(code);
 input.oninput=()=>{input.removeAttribute('aria-invalid');pageNotice();};
 input.onpaste=e=>{
  if(writing||!e.clipboardData)return;
  const code=normalize(e.clipboardData.getData('text'));
  if(valid(code)){e.preventDefault();input.value=code;input.oninput();}
 };
 $('teamJoinForm').onsubmit=e=>{
  e.preventDefault();
  if(writing||view!=='join')return;
  const code=normalize(input.value);
  if(!valid(code)){
   input.setAttribute('aria-invalid','true');
   pageNotice('请输入 8 位邀请码，只能包含字母和数字。',true);
   focus('teamCode');return;
  }
  input.value=code;
  void change('join',code);
 };
 async function copyLobbyText(value){
  try{await navigator.clipboard.writeText(value);return true;}catch{}
  const el=document.createElement('textarea'),prior=document.activeElement;
  el.value=value;el.setAttribute('aria-hidden','true');el.tabIndex=-1;
  Object.assign(el.style,{position:'fixed',left:'-2000px',top:'0',opacity:'0'});
  document.body.append(el);el.select();
  try{return document.execCommand('copy');}
  catch{return false;}
  finally{el.remove();prior?.focus({preventScroll:true});}
 }
 $('teamCopy').onclick=async()=>{
  const code=team?.code;if(!code)return;
  const copied=await copyLobbyText(code);
  if(hasMap()&&code===team.code)rosterNotice(copied?'邀请码已复制':'未能访问剪贴板。',!copied,2100);
 };
 $('teamCoords').onclick=async()=>{
  const coords=coordinateText();if(!coords||!planning)return;
  const copied=await copyLobbyText(coords);
  if(hasMap()&&planning)mapNotice(copied?'起飞点坐标已复制':'未能访问剪贴板。',!copied,2000);
 };
 function show(page){
  panel.hidden=page!=='team';
  if(page==='team'){
   planning=false;navigate(team?'member':'home',team?'teamPrepare':'teamCreate');
   void refresh();
  }else if(page==='flight'){
   planning=false;render();
   if(team){showPage('team');return;}
   void refresh();
  }else{planning=false;syncMap();}
 }
 setInterval(()=>{
  if(document.hidden||overlay.hidden||!team)return;
  if(active()&&view==='member')void refresh();
 },2000);
 return {show,sync,back,active,render,refresh,ready,report:mapNotice,memberNotice:rosterNotice,
  soloAllowed:()=>known&&!team&&!writing,hasTeam:()=>!!team,
  selfId:()=>team?.members.find(m=>m.self)?.id,busy:()=>writing};
}
