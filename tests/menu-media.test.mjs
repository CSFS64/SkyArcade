import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMediaRange} from '../menu-media-http.mjs';
import {normalizeMenuAudio,installMenuMedia,createTakeoffMedia,takeoffTailGain,TAKEOFF_MIN_SECONDS,TAKEOFF_PREPARE_SECONDS,transitionBands,TAKEOFF_TRANSITION_MS} from '../public/menu-media.mjs';
test('media ranges support sequential streaming, suffix and invalid ranges',()=>{
 assert.equal(parseMediaRange(undefined,100),null);
 assert.deepEqual(parseMediaRange('bytes=10-19',100),{start:10,end:19});
 assert.deepEqual(parseMediaRange('bytes=90-',100),{start:90,end:99});
 assert.deepEqual(parseMediaRange('bytes=-10',100),{start:90,end:99});
 assert.deepEqual(parseMediaRange('bytes=90-999',100),{start:90,end:99});
 for(const h of ['bytes=100-','bytes=-0','bytes=10-5','bytes=0-1,4-5','invalid'])assert.equal(parseMediaRange(h,100),false);
});
test('menu volume preferences have bounded values and safe defaults',()=>{
 assert.deepEqual(normalizeMenuAudio(),{volume:1,muted:false});
 assert.deepEqual(normalizeMenuAudio({volume:2,muted:true}),{volume:1,muted:true});
 assert.deepEqual(normalizeMenuAudio({volume:-1}),{volume:0,muted:false});
});
test('menu pages share one media pair and entry is gated',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),main=read('public/main.mjs'),server=read('server.mjs');
 for(const id of ['videoPreflight','enterWorld','flightPreparation','menuBackground','menuMusic','menuVolume','menuMute','videoCheckHint'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/id="flightPreparation" hidden/);assert.match(html,/id="enterWorld"[^>]*disabled hidden/);
 assert.match(html,/请按照浏览器硬件加速教程操作，随后重新测试。/);
 assert.doesNotMatch(main,/menuMedia\.setTesting/);
 assert.match(html,/id="menuBackground" autoplay muted loop playsinline preload="auto"/);
 assert.match(html,/id="menuMusic" loop preload="auto"/);
 assert.match(html,/src="\/menu-media\.mjs"/);
 assert.match(html,/id="menuVolume"[^>]*value="100"/);
 assert.match(server,/spawnAfterGroundContact\(reason,world\.spawn\)/);
 assert.match(server,/if\(spawn\)save\.run\(spawn\.x,spawn\.y,spawn\.z/);
 assert.match(server,/MenuPage_Background\.mp4/);assert.match(server,/Closer \[LvUsP58IkWU\]\.mp3/);
});

function mockMenu({rejectFirst=false,saved=null}={}){
 const handlers={},windowHandlers={},values={};
 const element=()=>({paused:true,value:'100',textContent:'',volume:1,muted:false,plays:0,events:{},setAttribute(){},classList:{add(){}},addEventListener(n,fn){this.events[n]=fn},play(){this.plays++;this.paused=false;return Promise.resolve()},pause(){this.paused=true}});
 for(const id of ['menuBackground','menuMusic','menuVolume','menuMute','menuVolumeValue','menuAudioHint'])values[id]=element();
 if(rejectFirst)values.menuMusic.play=function(){this.plays++;if(this.plays===1){this.paused=true;return Promise.reject(Error('NotAllowedError'));}this.paused=false;return Promise.resolve();};
 const doc={hidden:false,defaultView:{addEventListener:(n,fn)=>windowHandlers[n]=fn},body:{classList:{contains:()=>false}},getElementById:id=>values[id],addEventListener:(n,fn)=>handlers[n]=fn};
 const storage={getItem:()=>saved?JSON.stringify(saved):null,setItem(k,v){saved=JSON.parse(v)}};
 return {doc,storage,handlers,windowHandlers,values};
}
test('menu immediately attempts autoplay and shares a single controller',async()=>{
 const m=mockMenu(),c=installMenuMedia(m.doc,m.storage);await Promise.resolve();
 assert.equal(m.values.menuMusic.plays,1);assert.equal(m.values.menuMusic.volume,1);
 assert.equal(m.values.menuBackground.paused,false);assert.equal(m.values.menuMusic.paused,false);
 assert.equal(installMenuMedia(m.doc,m.storage),c);assert.equal(m.values.menuMusic.plays,1);
 c.setVisible(false);assert.equal(m.values.menuMusic.paused,true);assert.equal(m.values.menuBackground.paused,true);
 c.setVisible(true);await Promise.resolve();assert.equal(m.values.menuMusic.paused,false);
});
test('autoplay denial retries on actual interaction and mute remains reversible',async()=>{
 const m=mockMenu({rejectFirst:true});installMenuMedia(m.doc,m.storage);await Promise.resolve();
 assert.equal(m.values.menuMusic.paused,true);assert.equal(m.values.menuMute.textContent,'播放音乐');
 m.handlers.click({target:{}});await Promise.resolve();
 assert.equal(m.values.menuMusic.paused,false);assert.equal(m.values.menuMute.textContent,'静音');
 m.values.menuMute.events.click();assert.equal(m.values.menuMusic.paused,true);assert.equal(m.values.menuMusic.muted,true);
 m.values.menuMute.events.click();await Promise.resolve();assert.equal(m.values.menuMusic.paused,false);
});
test('saved volume and mute override default',()=>{
 const m=mockMenu({saved:{volume:.42,muted:true}});installMenuMedia(m.doc,m.storage);
 assert.equal(m.values.menuMusic.volume,.42);assert.equal(m.values.menuMusic.plays,0);
 assert.equal(m.values.menuVolume.value,'42');assert.equal(m.values.menuMute.textContent,'已静音');
});

test('menu video is not shaded and the launch sequence uses a real displayed frame',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),main=read('public/main.mjs'),css=read('public/style.css');
 assert.doesNotMatch(html,/class="menu-(shade|brand|version)"/);
 assert.match(css,/#menuBackground\{[^}]*filter:none;opacity:1/);
 assert.match(html,/id="flightLoading" hidden/);
 assert.match(main,/menuMedia\.fadeTo\(0/);
 assert.match(main,/if\(videoPreview\.signalStatus\(\)\.hasFrame\)return true/);
 assert.match(main,/loader\.classList\.add\('launch-reveal'\)/);
 assert.match(main,/finally\{\s*loader\.hidden=true/);
});
test('launch fade changes playback gain, not the stored volume preference',async()=>{
 const m=mockMenu({saved:{volume:.7,muted:false}}),c=installMenuMedia(m.doc,m.storage);await Promise.resolve();
 await c.fadeTo(0,0);assert.equal(m.values.menuMusic.volume,0);assert.equal(m.values.menuVolume.value,'70');assert.equal(m.values.menuMusic.paused,false);
 c.setVisible(false);assert.equal(m.values.menuMusic.paused,true);
 c.setVisible(true);await Promise.resolve();assert.equal(m.values.menuMusic.volume,.7);assert.equal(m.values.menuMusic.paused,false);
});

test('night terminal keeps unselected navigation transparent and selected entries outlined',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),css=read('public/style.css');
 assert.match(css,/--ui-red:#ff525c/);
 assert.match(css,/#overlay \.menu-primary,#overlay \.menu-secondary\{[^}]*background:transparent;color:var\(--ui-red\)/);
 assert.match(css,/\.menu-primary:hover:not\(:disabled\)[^}]*border-color:var\(--ui-yellow\)/);
 assert.match(css,/dialog::backdrop,body.live-menu dialog::backdrop\{background:transparent\}/);
 assert.match(html,/class="wordmark-sky"/);
 assert.doesNotMatch(html,/menu-title-index|menu-title-rule/);
});

test('menu fields share a lightweight baseline and no solid default background',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),css=read('public/style.css');
 assert.match(html,/class="menu-data-field status-field"/);
 assert.match(html,/class="menu-data-field name-field"/);
 assert.match(css,/\.menu-data-field\{[^}]*background:none/);
 assert.match(css,/#videoCheckStatus\{[^}]*background:transparent/);
 assert.match(css,/#overlay \.menu-name input\{[^}]*background:transparent/);
});
test('menu controller hint follows connection state, not idle axis values',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const main=read('public/main.mjs'),html=read('public/index.html'),css=read('public/style.css');
 assert.match(html,/id="padDiagnostic" data-state="waiting"[^>]*>未检测到手柄，若使用手柄，请晃动摇杆/);
 assert.match(main,/state=p\?'ready':'waiting'/);
 assert.match(main,/writeText\('padDiagnostic',p\?'手柄已连接':'未检测到手柄，若使用手柄，请晃动摇杆'\)/);
 assert.match(css,/#padDiagnostic\[data-state=waiting\]\{[^}]*animation:pad-wait-pulse/);
 assert.match(css,/#padDiagnostic\[data-state=ready\]\{animation:none\}/);
});

test('performance page has plain-language status and matching tutorial link',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),main=read('public/main.mjs'),css=read('public/style.css');
 assert.doesNotMatch(html,/class="video-baseline"/);
 assert.match(html,/id="videoCheckHelp"[^>]*>浏览器硬件加速教程<\/a>/);
 assert.match(main,/writeText\('videoCheckStatus','性能测试通过'\)/);
 assert.match(css,/#endRestart\{position:fixed;right:max\(6px,env\(safe-area-inset-right\)\);bottom:max\(6px,env\(safe-area-inset-bottom\)\)/);
});

test('takeoff timeline uses actual media time and retains remaining audio tail',async()=>{
 assert.equal(TAKEOFF_MIN_SECONDS,7);assert.equal(TAKEOFF_PREPARE_SECONDS,6.25);
 assert.equal(takeoffTailGain(7,7,12.25),1);
 assert.equal(takeoffTailGain(9.625,7,12.25),.5);
 assert.equal(takeoffTailGain(12.25,7,12.25),0);
 let clock=0,waits=0;
 const video={currentTime:0,duration:12.25,volume:1,muted:false,paused:true,ended:false,error:null,play(){this.paused=false;return Promise.resolve()},pause(){this.paused=true}};
 const c=createTakeoffMedia(video,{now:()=>clock,wait:async ms=>{clock+=ms;waits++;video.currentTime+=.25}});
 assert.equal(await c.start(),true);assert.equal(video.volume,1);
 assert.equal(await c.waitUntil(TAKEOFF_MIN_SECONDS),true);assert.equal(video.currentTime,7);assert.equal(waits,28);
 c.stop();assert.equal(video.paused,true);assert.equal(video.currentTime,0);
});
test('takeoff handles playback rejection, short media and stalled playback',async()=>{
 let clock=0;
 const video={currentTime:0,duration:6,volume:1,muted:false,ended:false,error:null,play(){return Promise.reject(Error('unavailable'))},pause(){}};
 const c=createTakeoffMedia(video,{now:()=>clock,wait:async ms=>{clock+=ms},stallMs:80});
 assert.equal(await c.start(),false);
 video.play=()=>Promise.resolve();assert.equal(await c.start(),true);
 assert.equal(await c.waitUntil(TAKEOFF_MIN_SECONDS),false);
 video.duration=12.25;assert.equal(await c.waitUntil(TAKEOFF_MIN_SECONDS),false);
 c.stop();
});
test('takeoff media route and cinematic gate preserve resume and first-frame requirements',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),main=read('public/main.mjs'),server=read('server.mjs'),css=read('public/style.css');
 assert.match(html,/id="takeoffVideo" playsinline preload="metadata"[^>]*src="\/menu-media\/takeoff\.mp4"/);
 assert.match(server,/public\/assets\/menu\/Takeoff\.mp4/);
 assert.match(main,/const wantsFilm=!joined\|\|needsRestart/);
 assert.match(main,/takeoffMedia\.waitUntil\(TAKEOFF_MIN_SECONDS\)/);
 assert.match(main,/if\(!frameReady\)throw/);
 assert.match(main,/takeoffMedia\.fadeTail\(\)/);
 assert.match(css,/#takeoffTransition\{position:absolute/);
 assert.match(main,/takeoffTransition\.play\(\)/);
 assert.match(css,/#takeoffVideo\{[^}]*object-fit:cover;object-position:center/);
});

test('autoplay retries after focus returns and accurately exposes browser denial',async()=>{
 const m=mockMenu({rejectFirst:true});installMenuMedia(m.doc,m.storage);await Promise.resolve();
 assert.equal(m.values.menuAudioHint.hidden,false);
 m.windowHandlers.focus();await Promise.resolve();assert.equal(m.values.menuMusic.plays,2);assert.equal(m.values.menuAudioHint.hidden,true);
 m.values.menuMute.events.click();m.windowHandlers.focus();assert.equal(m.values.menuMusic.plays,2);assert.equal(m.values.menuAudioHint.hidden,true);
});
test('transition bands progressively replace real image fragments and settle cleanly',()=>{
 assert.equal(TAKEOFF_TRANSITION_MS,520);
 assert.ok(transitionBands(0).every(b=>b.blend===0&&b.shift===0));
 assert.ok(transitionBands(.4).some(b=>b.blend>0&&b.blend<1&&b.shift!==0));
 assert.ok(transitionBands(1).every(b=>b.blend===1&&Math.abs(b.shift)<1e-8));
 assert.equal(transitionBands(.4).length,16);
});
