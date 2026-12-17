import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {candidateSizes,usableSample,runVideoPreflight,browserHelp,canEnterWorld,tutorialPath,preflightGuidance} from '../public/video-preflight.mjs';
const settings={enabled:true,autoResolution:true,maxWidth:1920,maxHeight:1080,bitrate:4};
const env={isSecureContext:true,VideoFrame:true,Worker:true},renderer={getContext:()=>({getExtension:()=>null})};
const good={sent:42,decoded:40,mean:50,p90:90};
test('fixed baseline ignores window dimensions and legacy resolution settings',()=>{
 for(const [w,h] of [[1920,1080],[640,360],[2560,1080],[720,1280]])assert.deepEqual(candidateSizes(w,h,settings),[{width:1280,height:720}]);
 assert.deepEqual(candidateSizes(800,600,{...settings,maxWidth:640,maxHeight:360}),[{width:1280,height:720}]);
});
test('preflight tests exactly 720p at 30 fps without a lower-resolution fallback',async()=>{
 let calls=[];
 const result=await runVideoPreflight({w:640,h:360,settings,fps:60,renderer,env,probe:async(size,fps)=>{calls.push({...size,fps});return {...size,...good}}});
 assert.equal(result.status,'pass');assert.equal(result.sample.width,1280);assert.equal(result.attempts.length,1);
 assert.deepEqual(calls,[{width:1280,height:720,fps:30}]);
});
test('unsupported, slow, off, and insecure contexts are distinct',async()=>{
 const common={w:1280,h:720,settings,fps:30,renderer,env};
 assert.equal((await runVideoPreflight({...common,env:{...env,isSecureContext:false}})).status,'unsupported');
 assert.equal((await runVideoPreflight({...common,settings:{...settings,enabled:false}})).status,'off');
 assert.equal((await runVideoPreflight({...common,probe:async size=>({...size,sent:40,decoded:0,reason:'unsupported'})})).status,'unsupported');
 const slow=await runVideoPreflight({...common,probe:async size=>({...size,sent:40,decoded:20,mean:500,p90:700})});
 assert.equal(slow.status,'slow');assert.equal(slow.sample.width,1280);assert.equal(slow.attempts.length,1);
 assert.equal(usableSample({sent:10,decoded:10,mean:1,p90:1},30),false);
 assert.equal(usableSample({sent:24,decoded:24,mean:1,p90:1},30),false);
 assert.equal(usableSample(good,30),true);
});
test('instructions are appropriate for browser and system',()=>{
 assert.match(browserHelp('Windows Edg/150'),/edge:\/\/gpu/);
 assert.match(browserHelp('Windows Edg/150'),/高性能 GPU/);
 assert.match(browserHelp('Firefox/140'),/about:support/);
 assert.match(browserHelp('Macintosh Safari/600'),/没有通用/);
});

test('admission requires successful real AVC preflight and valid resolution',()=>{
 for(const status of ['slow','unsupported','off','failed'])assert.equal(canEnterWorld({status,sample:{width:640,height:360}}),false);
 assert.equal(canEnterWorld(null),false);assert.equal(canEnterWorld({status:'pass'}),false);
 assert.equal(canEnterWorld({status:'pass',sample:{width:640,height:360}}),false);
 assert.equal(canEnterWorld({status:'pass',sample:{width:1280,height:720}}),true);
});
test('tutorial links select corresponding local HTML sections',()=>{
 assert.equal(tutorialPath('Windows Chrome/150 Edg/150'),'/hardware-acceleration.html#edge');
 assert.equal(tutorialPath('Windows Chrome/150',true),'/hardware-acceleration.html#brave');
 assert.equal(tutorialPath('Firefox/140'),'/hardware-acceleration.html#firefox');
 assert.equal(tutorialPath('Macintosh Safari/600'),'/hardware-acceleration.html#safari');
 assert.equal(tutorialPath('iPhone CriOS/150'),'/hardware-acceleration.html#mobile');
});

test('standard client blocks failed startup and has no silent compatibility admission',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const main=read('public/main.mjs'),preview=read('public/video-preview.mjs');
 assert.match(main,/function canLaunchNow\(\)\{return !joined&&!watching&&!watchPending&&!launching&&!menuSwitching&&canEnterWorld\(preflightResult\)&&!preflightBusy&&missionUI\.ready\(\)&&!missionUI\.busy\(\)/);
 assert.match(main,/finally\{preflightBusy=false;\$\('join'\)\.disabled=!canEnterWorld\(preflightResult\)/);
 assert.match(main,/requireAvc:true/);
 assert.match(main,/\$\('enterWorld'\)\.onclick=\(\)=>\{if\(!canEnterWorld\(preflightResult\)\|\|preflightBusy\)return/);
 assert.match(preview,/mode=localProfile\?\.requireAvc\?'failed':'approx'/);
 assert.match(main,/stopForVideoFailure\(\);return/);
 assert.doesNotMatch(main,/使用兼容效果进入/);
});
test('tutorial is served by the server and opens in a separate tab',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('public/index.html'),/id="videoCheckHelp"[^>]*target="_blank"/);
 assert.ok(read('server.mjs').includes("routes['/hardware-acceleration.html']"));
 const html=read('public/hardware-acceleration.html');
 for(const section of ['edge','chrome','firefox','brave','opera','safari','mobile','general','windows'])assert.ok(html.includes('id="'+section+'"'));
});

test('guidance for passed, first failure and repeated failure',()=>{
 assert.match(preflightGuidance(true,2).hint,/为达到最佳性能/);
 assert.equal(preflightGuidance(true,2).resizeHint,'');
 assert.match(preflightGuidance(false,1).hint,/随后重新测试/);
 assert.equal(preflightGuidance(false,1).resizeHint,'');
 assert.match(preflightGuidance(false,2).resizeHint,/缩小窗口/);
 assert.match(preflightGuidance(false,2).resizeHint,/采样分辨率保持不变/);
});

test('hardware tutorial begins with a choice and reveals only the appropriate browser and system steps',()=>{
 const html=readFileSync(new URL('../public/hardware-acceleration.html',import.meta.url),'utf8');
 assert.match(html,/data-choice="discrete">1\. 我的电脑有独立显卡/);
 assert.match(html,/data-choice="integrated">2\. 我的电脑没有独立显卡/);
 assert.match(html,/id="guidePage" hidden/);
 assert.match(html,/\$\('windowsStep'\)\.hidden=!\(discrete&&isWindows\)/);
 assert.match(html,/el\.hidden=el\.id!==browser/);
 assert.match(preflightGuidance(true).hint,/浏览器硬件加速教程/);
 assert.match(preflightGuidance(false).hint,/浏览器硬件加速教程/);
});
