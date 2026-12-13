// Independent UI polling: not part of the 20 Hz flight control network loop.
export function makeMissionUI({api,getToken,setToken,isJoined,isFlying}){
 const $=id=>document.getElementById(id);
 let account=null,authBusy=false,lastRound=null,pendingNotice=null,noticeTimer=null,pollBusy=false,rankAt=0,initialized=false;
 const saveToken=t=>{setToken(t);try{if(t)localStorage.setItem('sky.session',t);else localStorage.removeItem('sky.session');}catch{}};
 function renderAccount(message){
  const locked=isJoined(),registered=!!account;
  $('name').readOnly=registered;$('name').value=registered?account.username:$('name').value;
  $('accountInputs').hidden=registered||locked;$('accountLogout').hidden=!registered||locked;
  $('accountStatus').textContent=message||(registered?'已登录 · '+account.username:locked?'游客 · 本次飞行不计积分':'游客 · 登录后参加积分排名');
  $('accountLogin').disabled=$('accountRegister').disabled=$('accountLogout').disabled=authBusy||locked;
 }
 async function restore(){
  let old;try{old=localStorage.getItem('sky.session');}catch{}
  if(old){setToken(old);try{const r=await api('/api/account');account=r.account;if(account)$('name').value=account.username;}catch(e){if(e.status===401)saveToken(null);}}
  initialized=true;renderAccount();void refreshRank();
 }
 async function authenticate(mode){
  if(authBusy||isJoined()||!initialized)return;authBusy=true;renderAccount('正在验证账号…');
  try{
   const r=await api('/api/account/'+mode,{username:$('accountUser').value,password:$('accountPassword').value},mode==='register');
   saveToken(r.token);account=r.account;$('name').value=account.username;$('accountPassword').value='';renderAccount('已登录 · '+account.username);void refreshRank();
  }catch(e){renderAccount(e.message);}finally{authBusy=false;$('accountLogin').disabled=$('accountRegister').disabled=false;}
 }
 $('accountLogin').onclick=()=>void authenticate('login');$('accountRegister').onclick=()=>void authenticate('register');
 $('accountLogout').onclick=async()=>{if(authBusy||isJoined())return;authBusy=true;try{await api('/api/account/logout');saveToken(null);account=null;$('name').value='玩家';renderAccount();void refreshRank();}catch(e){renderAccount(e.message);}finally{authBusy=false;renderAccount();}};
 async function refreshRank(){
  try{const r=await api('/api/leaderboard');const rows=$('rankRows');rows.replaceChildren();
   for(const p of r.top){const row=document.createElement('div');row.className='rank-row';for(const v of [String(p.rank).padStart(2,'0'),p.name,String(p.points)]){const a=document.createElement('span');a.textContent=v;row.append(a);}if(r.own?.id===p.id)row.classList.add('own');rows.append(row);}
   $('ownRank').textContent=r.own?'我的排名 #'+r.own.rank+' · '+r.own.points+' 分':'游客 · 登录后参与排名';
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
 return {restore,poll,renderAccount,refreshRank,account:()=>account,ready:()=>initialized,busy:()=>authBusy};
}
