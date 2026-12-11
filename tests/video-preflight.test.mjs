import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {candidateSizes,usableSample,runVideoPreflight,browserHelp,canEnterWorld,tutorialPath} from '../public/video-preflight.mjs';
const settings={enabled:true,autoResolution:true,maxWidth:1920,maxHeight:1080,bitrate:4};
const env={isSecureContext:true,VideoFrame:true,Worker:true},renderer={getContext:()=>({getExtension:()=>null})};
const good={sent:42,decoded:40,mean:50,p90:90};
test('resolution tiers preserve aspect and deduplicate',()=>{
 assert.deepEqual(candidateSizes(1920,1080,settings).map(s=>s.width),[1920,1280,960,640]);
 assert.deepEqual(candidateSizes(640,360,settings),[{width:640,height:360}]);
 assert.equal(candidateSizes(1920,1080,{...settings,autoResolution:false}).length,1);
 assert.equal(candidateSizes(2560,1440,{...settings,maxWidth:1280,maxHeight:720})[0].width,1280);
});
test('preflight selects highest tested acceptable tier, not reported GPU name',async()=>{
 const result=await runVideoPreflight({w:1920,h:1080,settings,fps:30,renderer,env,probe:async size=>({...size,...good,mean:size.width>1280?400:50})});
 assert.equal(result.status,'pass');assert.equal(result.sample.width,1280);assert.equal(result.attempts.length,2);
});
test('unsupported, slow, off, and insecure contexts are distinct',async()=>{
 const common={w:1280,h:720,settings,fps:30,renderer,env};
 assert.equal((await runVideoPreflight({...common,env:{...env,isSecureContext:false}})).status,'unsupported');
 assert.equal((await runVideoPreflight({...common,settings:{...settings,enabled:false}})).status,'off');
 assert.equal((await runVideoPreflight({...common,probe:async size=>({...size,sent:40,decoded:0,reason:'unsupported'})})).status,'unsupported');
 const slow=await runVideoPreflight({...common,probe:async size=>({...size,sent:40,decoded:20,mean:500,p90:700})});
 assert.equal(slow.status,'slow');assert.equal(slow.sample.width,640);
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
 assert.equal(canEnterWorld({status:'pass',sample:{width:640,height:360}}),true);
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
 assert.match(main,/async function join\(\)\{if\(!canEnterWorld\(preflightResult\)\|\|preflightBusy\)return/);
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
