import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeVideoSettings,defaults,normalizeGrade,gradeDefaults,nextBalance,normalizePresentation} from '../public/video-preview.mjs';
test('video settings default, bounds and invalid input',()=>{
 assert.deepEqual(normalizeVideoSettings(),{...defaults});
 const s=normalizeVideoSettings({enabled:false,bitrate:99,fps:99,delay:-5,freeze:101,blocks:-1,blackout:'bad',vary:true});
 assert.deepEqual(s,{enabled:false,bitrate:12,delay:0,freeze:100,blocks:0,blackout:0,vary:true,glitch:0,trail:0});
 assert.deepEqual(normalizeVideoSettings(null),{...defaults});
});
test('video preview integration uses completed render and a separate display',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const main=read('public/main.mjs'),html=read('public/index.html'),server=read('server.mjs');
 assert.match(main,/sceneOutput\.render\(scene,camera\);if\(endCapture\)copyEndFrame\(canvas\);if\(endAt===null\)videoPreview\.capture\(now\)/);
 assert.match(main,/videoPreview\.present\(now\)/);
 assert.ok(html.includes('id="videoView"'));
 for(const id of ['videoSettings','openVideoMenu','videoApply','gradeSettings','openGradeMenu'])assert.ok(!html.includes('id="'+id+'"'),id);
 assert.ok(server.includes('/api/presentation'));
 for(const p of ['video-preview.mjs','video-codec-worker.mjs'])assert.ok(server.includes("'/"+p+"'"),p);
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
 assert.match(read('public/main.mjs'),/sceneOutput\.setGrade\(balance\.settings\(grade\.settings\(\)\),now\);sceneOutput\.render/);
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

test('host chooses a separate artistic monochrome view and invalid modes fall back to RGB',()=>{
 assert.equal(normalizePresentation({}).viewMode,'rgb');
 assert.equal(normalizePresentation({viewMode:'monochrome'}).viewMode,'monochrome');
 assert.equal(normalizePresentation({viewMode:'unknown'}).viewMode,'rgb');
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const light=read('public/visual-lighting.mjs'),main=read('public/main.mjs');
 assert.match(light,/monoArt/);
 assert.match(light,/texture2D\(printMap,surfaceUV\)/);
 assert.match(main,/lighting\.setViewMode\(currentViewMode\(\)\);sceneOutput\.setViewMode\(currentViewMode\(\)\)/);
 assert.equal(JSON.parse(read('presentation.json')).viewMode,'monochrome');
});

test('independent print artwork has a worker transfer and texture lifecycle',()=>{const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');assert.match(read('public/assets/landscape-art.js'),/printTone\(/);assert.ok(read('public/assets/landscape-worker.js').includes('art.print.buffer'));const terrain=read('public/stream-terrain.mjs');assert.ok(terrain.includes('e.printTex?.dispose()'));assert.ok(terrain.includes('blankPrint.dispose()'));assert.ok(terrain.includes('old.printTex=null;applyPrint(e,heldPrint)'));});
