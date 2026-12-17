// Account admission and mission UI run independently of flight control polling.
// Display only: the server still sorts by the full numeric rank and score.
export function formatRank(rank){return Number.isSafeInteger(rank)&&rank>0?(rank>999?'999+':String(rank).padStart(2,'0')):'—';}
const exitNoticeKey='sky.session.ended';
export function sessionExitNotice(){try{return sessionStorage.getItem(exitNoticeKey)||'';}catch{return '';}}
const exitHint=cause=>cause==='session_replaced'?'此账号已在另一窗口或设备登录，你已退出。':'会话已失效，请重新登录。';
function setExitNotice(cause){try{if(cause)sessionStorage.setItem(exitNoticeKey,cause);else sessionStorage.removeItem(exitNoticeKey);}catch{}}

export function makeMissionUI({api,getToken,setToken,isJoined,isFlying,isolated=false,onMode=()=>{},onLogout=()=>{},onLogoutError=()=>{},onSessionLoss=()=>{}}){
 const $=id=>document.getElementById(id);
 let account=null,authBusy=false,lastRound=null,pendingNotice=null,noticeTimer=null,pollBusy=false,rankAt=0,initialized=false,mode='login',admitted=false,checkBusy=false,exitMessage='';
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
 function showNotice(p){
  clearTimeout(noticeTimer);$('missionSpeaker').textContent=p.speaker;$('missionText').textContent=p.message;
  $('missionPortrait').src=p.avatar;$('missionNotice').hidden=false;noticeTimer=setTimeout(()=>$('missionNotice').hidden=true,p.durationMs);
 }
 $('missionPortrait').addEventListener('error',()=>{if(!$('missionPortrait').src.endsWith('/mission-avatar.svg'))$('missionPortrait').src='/mission-avatar.svg';});
 async function poll(){
  if(pollBusy)return;pollBusy=true;
  try{const r=await api('/api/missions',undefined,false);
   if(r.round?.id&&r.round.id!==lastRound){lastRound=r.round.id;pendingNotice=r.presentation;}
   if(pendingNotice&&isFlying()){showNotice(pendingNotice);pendingNotice=null;}
   if(Date.now()-rankAt>5000){rankAt=Date.now();void refreshRank();}
  }catch{}finally{pollBusy=false;}
 }
 return {restore,poll,renderAccount,refreshRank,invalidateSession,account:()=>account,ready:()=>initialized,busy:()=>authBusy,admitted:()=>admitted,waitForAdmission:()=>admission};
}

// The lobby uses the same menu shell as account, preflight and flight. A read
// updates the summary, never opens a panel or changes the player's navigation.
export function makeTeamMenu({api,getToken,prepare,showPage,inFlight}){
 const $=id=>document.getElementById(id);
 const panel=$('teamPanel'),input=$('teamCode'),invite=$('teamInvite'),status=$('teamStatus');
 const overlay=$('overlay'),map=$('teamMap'),mapPane=$('teamSpawn'),mapStatus=$('teamMapStatus');
 const active=()=>!panel.hidden&&!overlay.hidden;
 const titles={home:'多人联机',join:'加入队伍',member:'我的队伍',leave:'退出队伍'};
 const groups={home:'teamChoices',join:'teamJoinForm',member:'teamRoster',leave:'teamConfirm'};
 const modeNames={auto:'自动选点',manual:'自行选点',follow:'跟随房主'};
 let team=null,view='home',writing=false,reading=false,known=false,readError='',epoch=0;
 let copyTimer,mapReady=false;
 const showingMap=()=>active()&&known&&!!team&&(view==='member'||view==='leave');
 function mapNotice(message='',error=false){
  mapStatus.textContent=message;mapStatus.dataset.error=String(error);
 }
 function syncMap(){
  const show=showingMap();
  mapPane.hidden=!show;
  if(!show){
   if(map.hasAttribute('src')){map.removeAttribute('src');mapNotice();}
   mapReady=false;delete overlay.dataset.teamView;return;
  }
  overlay.dataset.teamView='roster';
  if(!map.hasAttribute('src'))map.src='/team-map/';
  if(!mapReady)return;
  const markers=(team.members??[]).flatMap(m=>{
   const p=m.current??m.planned;
   return p?[{x:p.x,z:p.z,self:m.self,host:m.host,name:m.name,live:!!m.current}]:[];
  });
  map.contentWindow?.postMessage({type:'sky-team-map:state',enabled:view==='member'&&!writing&&!inFlight(),markers},location.origin);
 }
 function notice(message='',error=false){
  clearTimeout(copyTimer);
  delete status.dataset.stale;
  status.textContent=message;
  status.dataset.error=String(error);
 }
 function focus(id){
  if(!active())return;
  $('menuShell').scrollTop=0;
  $(id).focus({preventScroll:true});
  $(id).scrollIntoView({block:'nearest'});
 }
 function render(){
  const locked=inFlight(),selectable=known&&!locked;
  $('teamSummary').textContent=!known?(readError?'未同步':'同步中…'):team?team.count+' / '+team.limit+' 人':'单飞';
  syncMap();
  if(!active())return;
  $('menuStage').textContent=titles[view];
  for(const [step,id] of Object.entries(groups))$(id).hidden=!known||step!==view||(step==='home'&&locked);
  $('teamOpenLeave').hidden=!(view==='member'&&selectable);
  $('teamRetry').hidden=known||!readError;
  $('teamBackLabel').textContent=view==='join'?'返回多人联机':view==='leave'?'取消退出':locked?'返回暂停菜单':'返回飞行准备';
  for(const id of ['teamCreate','teamOpenJoin','teamJoin','teamOpenLeave','teamLeave','teamBack'])$(id).disabled=writing;
  input.readOnly=writing;
  if(!known){notice(readError||'正在同步队伍…',!!readError);return;}
  if(!team){
   if(locked)notice('本次飞行结束后可以创建或加入队伍。');
   return;
  }
  const count=team.count+' / '+team.limit;
  if($('teamCount').textContent!==count)$('teamCount').textContent=count;
  $('teamSlot').textContent=team.slot+' 号位'+(team.host?' · 房主':'');
  const mode=modeNames[team.mode]??modeNames.auto,p=team.spawn;
  $('teamSpawnSummary').textContent=locked?'当前飞行尚未结束。地图可查看，起飞点将在下次起飞前开放调整。':
   mode+(p?' · X '+Math.round(p.x)+' / Z '+Math.round(p.z):' · 起飞时选定')+
   (team.mode==='manual'?' · 仅用于本次起飞':team.mode==='follow'?' · 和房主从同一区域起飞':'');
  const editing=!locked&&view==='member';
  $('teamMapHelp').textContent=(editing?'点击地图选择起飞点。':'')+'可拖动、滚轮缩放。菱形是计划起飞点，圆点是队友当前位置。';
  $('teamSpawnOptions').hidden=!editing;
  $('teamSpawnFollow').hidden=team.host===true;
  for(const [id,mode] of [['teamSpawnAuto','auto'],['teamSpawnFollow','follow']]){
   $(id).disabled=writing;$(id).setAttribute('aria-pressed',String(team.mode===mode));
  }
  if(invite.value!==team.code)invite.value=team.code;
  $('teamHint').textContent=team.count===team.limit?'队伍已满。':'把邀请码发给队友，就能加入这个队伍。';
  $('teamLeaveHint').textContent=team.count===1?'你是最后一名队员。退出后，队伍将解散，邀请码也会失效。':'退出后将恢复单飞。你可以凭邀请码重新加入未满的队伍。';
 }
 function navigate(step,focusId){
  view=step;
  notice();
  input.removeAttribute('aria-invalid');
  render();
  if(focusId)focus(focusId);
 }
 function back(){
  if(writing)return;
  if(view==='join'){navigate('home','teamOpenJoin');return;}
  if(view==='leave'){navigate('member','teamOpenLeave');return;}
  showPage('flight');
  $('openTeamMenu').focus();
 }
 function sync(next){
  // A delayed GET must not overwrite a mutation or the snapshot returned at takeoff.
  epoch++;reading=false;
  const changed=!known||team?.code!==next?.code;
  team=next;known=true;readError='';
  if(changed){
   input.value='';
   navigate(team?'member':'home',team||inFlight()?'teamBack':'teamCreate');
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
   const recovered=status.dataset.stale==='true';
   sync(r.team);
   if(recovered&&active()&&status.dataset.stale==='true')notice();
  }catch(e){
   if(ticket!==epoch)return;
   reading=false;readError=errorText(e);render();
   if(known&&active()&&view==='member'){
    notice(e.status===401||e.status===409?readError:'队伍暂未同步，稍后自动重试。',true);
    status.dataset.stale='true';
   }
  }
 }
 async function change(action,code=''){
  if(writing||!known||!active()||inFlight())return;
  if(({create:'home',join:'join',leave:'leave'})[action]!==view)return;
  epoch++;reading=false;writing=true;render();
  notice({create:'正在创建队伍…',join:'正在加入队伍…',leave:'正在退出队伍…'}[action]);
  try{
   await prepare();
   const r=await api('/api/team',{action,code});
   writing=false;sync(r.team);
   notice({create:'队伍已创建。',join:'已加入队伍。',leave:'已退出队伍。'}[action]);
  }catch(e){
   writing=false;render();notice(errorText(e),true);
   if(action==='join'){focus('teamCode');input.select();}
   else focus(action==='leave'?'teamBack':'teamCreate');
  }
 }
 async function selectSpawn(mode,point={}){
  if(writing||!showingMap()||view!=='member'||inFlight())return;
  epoch++;reading=false;writing=true;render();mapNotice('正在保存起飞点…');
  try{
   const r=await api('/api/team',{action:'spawn',mode,x:point.x,z:point.z});
   writing=false;sync(r.team);mapNotice({auto:'已改为自动选点。',manual:'起飞点已保存，起飞前还可以调整。',follow:'下次将跟随房主起飞。'}[mode]);
  }catch(e){writing=false;render();mapNotice(errorText(e),true);}
 }
 addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==map.contentWindow||!showingMap())return;
  const d=e.data;
  if(d?.type==='sky-team-map:ready'){mapReady=true;syncMap();}
  else if(d?.type==='sky-team-map:back')back();
  else if(d?.type==='sky-team-map:outside'&&view==='member')mapNotice('请在地图范围内选择起飞点。',true);
  else if(d?.type==='sky-team-map:pick'&&Number.isFinite(d.x)&&Number.isFinite(d.z))void selectSpawn('manual',d);
 });
 $('teamSpawnAuto').onclick=()=>selectSpawn('auto');
 $('teamSpawnFollow').onclick=()=>selectSpawn('follow');
 $('openTeamMenu').onclick=()=>showPage('team');
 $('teamCreate').onclick=()=>change('create');
 $('teamOpenJoin').onclick=()=>navigate('join','teamCode');
 $('teamOpenLeave').onclick=()=>navigate('leave','teamBack');
 $('teamLeave').onclick=()=>change('leave');
 $('teamBack').onclick=back;
 $('teamRetry').onclick=()=>{focus('teamBack');void refresh();};
 const normalize=value=>value.normalize('NFKC').replace(/\s+/g,'').toUpperCase();
 const valid=code=>/^[A-Z0-9]{8}$/.test(code);
 input.oninput=()=>{input.removeAttribute('aria-invalid');notice();};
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
   notice('请输入 8 位邀请码，只能包含字母和数字。',true);
   focus('teamCode');return;
  }
  input.value=code;
  void change('join',code);
 };
 invite.onclick=()=>invite.select();
 $('teamCopy').onclick=async()=>{
  const code=team?.code;
  if(!code)return;
  try{
   await navigator.clipboard.writeText(code);
   if(!active()||view!=='member'||code!==team?.code)return;
   notice('邀请码已复制。');
   copyTimer=setTimeout(()=>notice(),2200);
  }catch{
   if(!active()||view!=='member'||code!==team?.code)return;
   invite.focus();invite.select();
   notice('已选中邀请码，请手动复制。');
  }
 };
 function show(page){
  panel.hidden=page!=='team';
  if(page==='team'){
   navigate(team?'member':'home',team||inFlight()||!known?'teamBack':'teamCreate');
   void refresh();
  }else if(page==='flight'){
   input.value='';
   render();void refresh();
  }else syncMap();
 }
 // Keep the host's member count current without polling during gameplay, on
 // other screens, or during entry of an invite code or a leave confirmation.
 setInterval(()=>{
  if(!team||document.hidden||$('overlay').hidden)return;
  if(!$('flightPreparation').hidden)void refresh();
 },5000);
 setInterval(()=>{if(!document.hidden&&showingMap()&&view==='member')void refresh();},2000);
 return {show,sync,back,active,busy:()=>writing||(!known&&reading)};
}
