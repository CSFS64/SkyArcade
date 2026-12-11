import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeVideoSettings,defaults} from '../public/video-preview.mjs';
test('video settings default, bounds and invalid input',()=>{
 assert.deepEqual(normalizeVideoSettings(),{...defaults});
 const s=normalizeVideoSettings({enabled:false,bitrate:99,fps:99,delay:-5,freeze:101,blocks:-1,blackout:'bad',vary:true});
 assert.deepEqual(s,{enabled:false,bitrate:12,delay:0,freeze:100,blocks:0,blackout:0,vary:true});
 assert.deepEqual(normalizeVideoSettings(null),{...defaults});
});
test('video preview integration uses completed render and a separate display',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const main=read('public/main.mjs'),html=read('public/index.html'),server=read('server.mjs');
 assert.match(main,/sceneOutput\.render\(scene,camera\);videoPreview\.capture\(now\)/);
 assert.match(main,/videoPreview\.present\(now\)/);
 for(const id of ['videoView','videoSettings','openVideoMenu','videoEnabled','videoApply','video_bitrate','video_delay','video_freeze','video_blocks','video_blackout']){
  assert.ok(html.includes('id="'+id+'"'),id);
 }
 for(const p of ['video-preview.mjs','video-codec-worker.mjs'])assert.ok(server.includes("'/"+p+"'"),p);
});
test('legacy video FPS preference is ignored and no second capture clock exists',()=>{
 assert.equal('fps' in normalizeVideoSettings({fps:24}),false);
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('public/main.mjs'),/makeVideoPreview\(canvas,\$\('videoView'\),renderLimit\)/);
 assert.doesNotMatch(read('public/video-preview.mjs'),/settings\.fps|lastCapture/);
 assert.doesNotMatch(read('public/index.html'),/id="video_fps"/);
});
