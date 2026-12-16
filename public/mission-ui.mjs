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
