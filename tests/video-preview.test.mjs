import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {codecWatchdogTime,normalizeVideoSettings,defaults,normalizeGrade,gradeDefaults,nextBalance,normalizePresentation,formatStationDistance,formatSignalTelemetry,videoDimensions,formatFlightDistance,linkQualityDisplay,VIDEO_BASELINE,fitVideoViewport} from '../public/video-preview.mjs';
test('video settings default, bounds and invalid input',()=>{
 assert.deepEqual(normalizeVideoSettings(),{...defaults});
 const s=normalizeVideoSettings({enabled:false,bitrate:99,fps:99,delay:-5,freeze:101,blocks:-1,blackout:'bad',vary:true});
 assert.deepEqual(s,{enabled:false,linkMode:'fixed',autoResolution:false,maxWidth:0,maxHeight:0,bitrate:12,delay:0,freeze:100,blocks:0,blackout:0,vary:true,glitch:0,trail:0,burst:1500,heal:40});
 assert.deepEqual(normalizeVideoSettings(null),{...defaults});
});
test('video preview integration uses completed render and a separate display',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const main=read('public/main.mjs'),html=read('public/index.html'),server=read('server.mjs');
 assert.match(main,/timedStage\('renderSubmit',\(\)=>sceneOutput\.render\(scene,camera\)\)/);assert.match(main,/if\(endCapture\)\{endCapture=false;timedStage\('videoCapture',\(\)=>videoPreview\.captureFinal\(performance\.now\(\)\)\);\}else if\(endAt===null\)timedStage\('videoCapture',\(\)=>videoPreview\.capture\(performance\.now\(\)\)\)/);assert.ok(main.indexOf("timedStage('renderSubmit'")<main.indexOf("timedStage('videoCapture'"));
 assert.match(main,/videoPreview\.present\(now\)/);
 assert.ok(html.includes('id="videoView"'));
 for(const id of ['videoSettings','openVideoMenu','videoApply','gradeSettings','openGradeMenu'])assert.ok(!html.includes('id="'+id+'"'),id);
 assert.ok(server.includes('/api/presentation'));
 for(const p of ['video-preview.mjs','video-codec-worker.mjs','link-artifacts.mjs','game-video-quality.mjs','video-preflight.mjs'])assert.ok(server.includes("'/"+p+"'"),p);
});
test('legacy video FPS preference is ignored and no second capture clock exists',()=>{
 assert.equal('fps' in normalizeVideoSettings({fps:24}),false);
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('public/main.mjs'),/makeVideoPreview\(canvas,\$\('videoView'\),renderLimit\)/);
 assert.doesNotMatch(read('public/video-preview.mjs'),/settings\.fps|lastCapture/);
 assert.doesNotMatch(read('public/index.html'),/id="video_fps"/);
});

test('optional image grade is bounded and defaults are stable',()=>{
 assert.deepEqual(normalizeGrade(),{...gradeDefaults});
 assert.deepEqual(normalizeGrade({enabled:false,exposure:99,contrast:-2,saturation:10,warmth:-8,vignette:4,grain:-1,sharpness:2}),{enabled:false,exposure:1,contrast:.8,saturation:1.5,warmth:-1,vignette:.25,grain:0,sharpness:.6,softness:0,colorShift:0,autoBalance:false});
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('public/main.mjs'),/sceneOutput\.setGrade\(balance\.settings\(grade\.settings\(\)\),now\);gpuProfiler\?\.poll\(\);gpuProfiler\?\.begin\(\);try\{timedStage\('renderSubmit',\(\)=>sceneOutput\.render/);
 for(const id of ['videoDiagnostics'])assert.ok(read('public/index.html').includes('id="'+id+'"'));
});

test('optional artistic controls are off by default and brightness correction is bounded',()=>{
 assert.equal(normalizeGrade().autoBalance,false);assert.equal(normalizeVideoSettings().glitch,0);assert.equal(normalizeVideoSettings().trail,0);
 assert.ok(nextBalance(0,.1)>0);assert.ok(nextBalance(0,.9)<0);assert.equal(nextBalance(0,.43),0);assert.equal(nextBalance(.65,.02),.65);
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');for(const id of ['video_glitch','video_trail','gradeAutoBalance','grade_softness','grade_colorShift'])assert.ok(!html.includes('id="'+id+'"'));
});

test('host presentation disables retired effects and ignores legacy local settings',()=>{
 const p=normalizePresentation({video:{bitrate:6,blackout:100,glitch:100},grade:{exposure:.2}});
 assert.equal(p.video.bitrate,6);assert.equal(p.video.blackout,0);assert.equal(p.video.glitch,0);assert.equal(p.grade.exposure,.2);
 const main=readFileSync(new URL('../public/main.mjs',import.meta.url),'utf8');
 assert.match(main,/videoPreview\.suspend\(\)/);assert.match(main,/videoPreview\.resume\(\)/);
 const module=readFileSync(new URL('../public/video-preview.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(module,/localStorage/);
});

test('menus skip expensive local presentation while the multiplayer timer remains independent',()=>{const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');const main=read('public/main.mjs'),html=read('public/index.html'),css=read('public/style.css');assert.match(main,/if\(!livePresentation\(\)\)\{[^{}]*if\(!endCapture\)return;\}/);assert.ok(main.includes('return joined&&!needsRestart&&endAt===null&&!document.hidden'));assert.ok(main.includes('if(livePresentation())videoPreview.resume();else if(!endDrain)videoPreview.suspend()'));assert.ok(main.includes("if(livePresentation())timedStage('videoPresent',()=>videoPreview.present(now))"));assert.ok(html.includes('СИГНАЛ ВТРАЧЕНО'));assert.ok(main.includes('netTimer=setInterval(network,50)'));assert.ok(!css.includes('backdrop-filter:blur'));for(const id of ['mouseOptions','keyboardOptions','gamepadOptions','hudCenterX','hudCenterY'])assert.ok(html.includes('id="'+id+'"'));});

test('link settings are host-provided, bounded and compatible with older configuration',()=>{
 assert.equal(defaults.blocks,40);assert.equal(defaults.burst,1500);assert.equal(defaults.heal,40);
 const p=normalizePresentation({video:{blocks:100,burst:9000,heal:-1}});
 assert.equal(p.video.blocks,100);assert.equal(p.video.burst,4000);assert.equal(p.video.heal,0);
 const legacy=normalizePresentation({video:{blocks:8}});
 assert.equal(legacy.video.blocks,8);assert.equal(legacy.video.burst,1500);
});

test('dynamic presentation mode is opt-in for old config and off bypasses preview',()=>{
 assert.equal(normalizeVideoSettings({}).linkMode,'fixed');
 assert.equal(normalizeVideoSettings({linkMode:'dynamic'}).linkMode,'dynamic');
 assert.equal(normalizeVideoSettings({linkMode:'off'}).enabled,false);
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('public/main.mjs'),/videoPreview\.updateQuality\(gameVideoQuality\.sample/);
 assert.equal(JSON.parse(read('presentation.json')).video.linkMode,'dynamic');
});

test('station distance reports straight-line and horizontal game distance',()=>{
 assert.equal(formatStationDistance({x:300,y:400,z:0},{x:0,y:0,z:0}),'地面站距离 500 m · 水平 300 m');
 assert.match(formatStationDistance({x:3000,y:0,z:0},{x:0,y:0,z:0}),/3\.00 km/);
 assert.equal(formatStationDistance(null,null),'地面站距离 —');
});
test('signal telemetry distinguishes requested, measured, current-frame and simulated state',()=>{
 const s={"enabled":true,"linkMode":"dynamic","mode":"avc","gameQuality":0.42,"frozen":true,"bad":true,"damagedBlocks":12,"totalBlocks":100,"damagePercent":12,"hasFrame":true,"targetMbps":1.2,"requestedMbps":1.5,"measuredMbps":1.4,"fps":30,"delay":120,"frameAge":230,"freezeRemaining":300,"blocks":40,"burst":1500,"heal":40,"freeze":3};
 const text=formatSignalTelemetry(s);
 assert.match(text,/42% 较差 · 整帧冻结/);assert.match(text,/当前帧龄 230 ms/);assert.match(text,/12\/100 \(12%\)/);
 assert.match(formatSignalTelemetry({...s,mode:'approx'}),/不适用/);
 assert.match(formatSignalTelemetry({...s,enabled:false,linkMode:'off'}),/关闭/);
 assert.match(formatSignalTelemetry({...s,gameQuality:null,linkMode:'fixed'}),/固定参数/);
 assert.match(formatSignalTelemetry({...s,mode:'starting'}),/初始化/);
});
test('distance and signal status are shown in the normal telemetry panel',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),css=read('public/style.css'),main=read('public/main.mjs');
 for(const id of ['stationDistance','linkQuality']){assert.ok(html.includes('id="'+id+'"'));assert.ok(css.includes(':not(#'+id+')'));}
 assert.match(main,/videoPreview\.signalStatus\(performance\.now\(\)\)/);
 assert.match(main,/now-lastTelemetry>=250/);
});

test('codec dimensions preserve aspect, even sizes, native mode and never upscale',()=>{
 for(const [args,expected] of [[[1536,735,960,540],{"width":960,"height":458}],[[1920,1080,960,540],{"width":960,"height":540}],[[800,600,960,540],{"width":720,"height":540}],[[640,360,960,540],{"width":640,"height":360}],[[1537,735,0,0],{"width":1536,"height":734}],[[1080,1920,960,540],{"width":302,"height":540}],[[1,1,960,540],{"width":2,"height":2}]])assert.deepEqual(videoDimensions(...args),expected);
 const defaults=normalizeVideoSettings();assert.equal(defaults.maxWidth,0);assert.equal(defaults.maxHeight,0);
 assert.equal(normalizeVideoSettings({maxWidth:-1}).maxWidth,0);
 assert.equal(normalizeVideoSettings({maxHeight:99999}).maxHeight,4320);
});
test('codec resolution is independent from render and damage canvas dimensions',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');const v=read('public/video-preview.mjs');
 assert.match(v,/width:codecW,height:codecH,bitrate,fps:renderFps/);
 assert.match(v,/display\.width=w;display\.height=h/);
 assert.match(v,/createLinkModel\(w,h\)/);
 assert.match(v,/if\(stage\.width!==codecW\|\|stage\.height!==codecH\)/);
 assert.match(v,/readyAt:performance\.now\(\)/);
 const c=JSON.parse(read('presentation.json')).video;assert.equal(c.autoResolution,false);assert.equal(c.maxWidth,1280);assert.equal(c.maxHeight,720);
});

test('compact HUD shows station distance and five-bar LQ',()=>{
 assert.equal(formatFlightDistance({x:300,y:400,z:0},{x:0,y:0,z:0}),'500 m');
 assert.equal(formatFlightDistance(null,null),'—');
 assert.deepEqual(linkQualityDisplay({mode:'avc',gameQuality:.73}),{text:'LQ 73%',bars:4});
 assert.deepEqual(linkQualityDisplay({mode:'avc',gameQuality:0}),{text:'LQ 0%',bars:0});
 assert.deepEqual(linkQualityDisplay({mode:'avc',gameQuality:1}),{text:'LQ 100%',bars:5});
 assert.deepEqual(linkQualityDisplay({mode:'failed',gameQuality:.73}),{text:'LQ —',bars:0});
});

test('fixed sampling baseline is independent of fitted viewport',()=>{
 assert.deepEqual(VIDEO_BASELINE,{width:1280,height:720,fps:30});
 assert.deepEqual(fitVideoViewport(1920,1080),{width:1920,height:1080,left:0,top:0});
 assert.deepEqual(fitVideoViewport(2560,1080),{width:1920,height:1080,left:320,top:0});
 assert.deepEqual(fitVideoViewport(800,600),{width:800,height:450,left:0,top:75});
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'),main=read('public/main.mjs'),preview=read('public/video-preview.mjs');
 assert.match(main,/const renderLimit=VIDEO_BASELINE\.fps/);
 assert.match(main,/renderer\.setSize\(\.\.\.displaySize\(\),false\)/);
 assert.match(main,/function displaySize\(\)\{return \[VIDEO_BASELINE\.width,VIDEO_BASELINE\.height\]/);
 assert.match(main,/fixedBaseline:true/);
 assert.match(preview,/const \{width:cw,height:ch\}=fixed\?VIDEO_BASELINE/);
});

test('codec watchdog starts at first actual capture after a long deliberate warmup',()=>{assert.deepEqual(codecWatchdogTime(12000,null,1000,1100),{started:12000,lastDecoded:12000});assert.deepEqual(codecWatchdogTime(12033,12000,12000,12000),{started:12000,lastDecoded:12000});assert.deepEqual(codecWatchdogTime(17033,12033,12000,12000),{started:16967,lastDecoded:16967});});
