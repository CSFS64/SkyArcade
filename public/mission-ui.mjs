// Account admission and mission UI run independently of flight control polling.
// Display only: the server still sorts by the full numeric rank and score.
export function formatRank(rank){return Number.isSafeInteger(rank)&&rank>0?(rank>999?'999+':String(rank).padStart(2,'0')):'—';}
export function makeMissionUI({api,getToken,setToken,isJoined,isFlying,isolated=false,onMode=()=>{},onLogout=()=>{},onLogoutError=()=>{}}){
 const $=id=>document.getElementById(id);
 let account=null,authBusy=false,lastRound=null,pendingNotice=null,noticeTimer=null,pollBusy=false,rankAt=0,initialized=false,mode='login',admitted=false;
 let resolveAdmission;const admission=new Promise(resolve=>{resolveAdmission=resolve;});
 const saveToken=t=>{setToken(t);try{const storage=isolated?sessionStorage:localStorage,key=isolated?'sky.isolated.session':'sky.session';if(t)storage.setItem(key,t);else storage.removeItem(key);}catch{}};
 function renderAccount(message){
  const registered=!!account,locked=authBusy||!initialized||admitted||isJoined();
  $('name').readOnly=registered;if(registered)$('name').value=account.username;
  $('accountInputs').hidden=registered;$('accountSaved').hidden=!registered;
  $('accountSavedName').textContent=account?.username??'';
  for(const id of ['accountLogin','accountRegister','accountGuest','accountContinue','accountLogout'])$(id).disabled=locked;
  $('accountUser').disabled=$('accountPassword').disabled=locked;
  $('flightLogout').hidden=!registered;$('flightLogout').disabled=authBusy||!initialized;
  $('accountStatus').textContent=message??(registered?'已登录':mode==='register'?'注册后即可参与世界任务与积分排名。':'登录后参与世界任务与积分排名。');
 }
 function setMode(next){mode=next;onMode(mode);$('accountLogin').textContent=mode==='register'?'注册并登录':'登录';$('accountRegister').textContent=mode==='register'?'返回登录':'创建账号';$('accountPassword').autocomplete=mode==='register'?'new-password':'current-password';$('accountPassword').value='';$('accountHint').hidden=mode!=='register';renderAccount();}
 function admit(){if(admitted)return;admitted=true;renderAccount();resolveAdmission();}
 async function restore(){
  let old;try{old=isolated?sessionStorage.getItem('sky.isolated.session'):localStorage.getItem('sky.session');}catch{}
  let message;
  if(old){setToken(old);try{const r=await api('/api/account');account=r.account;if(account)$('name').value=account.username;}catch(e){if(e.status===401)saveToken(null);else{message='账号恢复失败，请重新登录。';saveToken(null);}}}
  initialized=true;renderAccount(message);
 }
 async function authenticate(){
  if(authBusy||admitted||isJoined()||!initialized)return;
  authBusy=true;renderAccount('正在验证账号…');let error=null;
  try{
   const r=await api('/api/account/'+mode,{username:$('accountUser').value,password:$('accountPassword').value},mode==='register');
   saveToken(r.token);account=r.account;$('name').value=account.username;$('accountPassword').value='';admit();
  }catch(e){error=e.message;}finally{authBusy=false;renderAccount(error??undefined);}
 }
 $('accountForm').addEventListener('submit',e=>{e.preventDefault();void authenticate();});
 $('accountRegister').onclick=()=>{if(!authBusy&&!admitted&&initialized)setMode(mode==='login'?'register':'login');};
 $('accountGuest').onclick=()=>{if(!authBusy&&!admitted&&initialized&&!account)admit();};
 $('accountContinue').onclick=()=>{if(!authBusy&&!admitted&&initialized&&account)admit();};
 async function logout(){
  if(authBusy||!initialized||!account)return;
  authBusy=true;renderAccount('正在退出登录…');let error;
  try{
   try{await api('/api/account/logout',{});}catch(e){if(e.status!==401)throw e;}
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
 return {restore,poll,renderAccount,refreshRank,account:()=>account,ready:()=>initialized,busy:()=>authBusy,admitted:()=>admitted,waitForAdmission:()=>admission};
}

// The lobby uses the same menu shell as account, preflight and flight. A read
// updates the summary, never opens a panel or changes the player's navigation.
export function makeTeamMenu({api,getToken,prepare,showPage,inFlight}){
 const $=id=>document.getElementById(id);
 const panel=$('teamPanel'),input=$('teamCode'),invite=$('teamInvite'),status=$('teamStatus');
 const active=()=>!panel.hidden&&!$('overlay').hidden;
 const titles={home:'多人联机',join:'加入队伍',member:'我的队伍',leave:'退出队伍'};
 const groups={home:'teamChoices',join:'teamJoinForm',member:'teamRoster',leave:'teamConfirm'};
 let team=null,view='home',writing=false,reading=false,known=false,readError='',epoch=0;
 let copyTimer;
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
  $('teamSlot').textContent=team.slot+' 号位';
  if(invite.value!==team.code)invite.value=team.code;
  $('teamHint').textContent=team.count===team.limit?'队伍已满。':'把邀请码发给队友，组队后可在同一区域起飞。';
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
  if(e.status===401)return '会话已失效，请刷新页面重新登录。';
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
    notice('人数更新失败，稍后自动重试。',true);status.dataset.stale='true';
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
  }
 }
 // Keep the host's member count current without polling during gameplay, on
 // other screens, or during entry of an invite code or a leave confirmation.
 setInterval(()=>{
  if(!team||document.hidden||$('overlay').hidden)return;
  if((active()&&view==='member')||!$('flightPreparation').hidden)void refresh();
 },5000);
 return {show,sync,back,active,busy:()=>writing||(!known&&reading)};
}
