import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMediaRange} from '../menu-media-http.mjs';
import {normalizeMenuAudio} from '../public/menu-media.mjs';
test('media ranges support sequential streaming, suffix and invalid ranges',()=>{
 assert.equal(parseMediaRange(undefined,100),null);
 assert.deepEqual(parseMediaRange('bytes=10-19',100),{start:10,end:19});
 assert.deepEqual(parseMediaRange('bytes=90-',100),{start:90,end:99});
 assert.deepEqual(parseMediaRange('bytes=-10',100),{start:90,end:99});
 assert.deepEqual(parseMediaRange('bytes=90-999',100),{start:90,end:99});
 for(const h of ['bytes=100-','bytes=-0','bytes=10-5','bytes=0-1,4-5','invalid'])assert.equal(parseMediaRange(h,100),false);
});
test('menu volume preferences have bounded values and safe defaults',()=>{
 assert.deepEqual(normalizeMenuAudio(),{volume:.35,muted:false});
 assert.deepEqual(normalizeMenuAudio({volume:2,muted:true}),{volume:1,muted:true});
 assert.deepEqual(normalizeMenuAudio({volume:-1}),{volume:0,muted:false});
});
test('menu pages share one media pair and entry is gated',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('public/index.html'),main=read('public/main.mjs'),server=read('server.mjs');
 for(const id of ['videoPreflight','enterWorld','flightPreparation','menuBackground','menuMusic','menuVolume','menuMute','videoCheckHint'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/id="flightPreparation" hidden/);assert.match(html,/id="enterWorld"[^>]*disabled hidden/);
 assert.match(html,/请按照显卡加速教程操作，随后重新测试。/);
 assert.match(main,/menuMedia\.setTesting\(true\)/);assert.match(main,/menuMedia\.setTesting\(false\)/);
 assert.match(server,/spawnAfterGroundContact\(reason,world\.spawn\)/);
 assert.match(server,/if\(spawn\)save\.run\(spawn\.x,spawn\.y,spawn\.z/);
 assert.match(server,/MenuPage_Background\.mp4/);assert.match(server,/Closer \[LvUsP58IkWU\]\.mp3/);
});
