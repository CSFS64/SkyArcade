import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../public/'+p,import.meta.url),'utf8');
test('temporary flight performance readout uses measured presentation and current frame age',()=>{
 const html=read('index.html'),css=read('style.css'),main=read('main.mjs');
 assert.match(html,/id="performanceReadout"/);
 assert.match(css,/:not\(#performanceReadout\)/);
 assert.match(main,/signal\.frameAge/);
 assert.match(main,/signal\.fps/);
 assert.match(main,/frames\*1000\/\(now-lastFps\)/);
 assert.match(main,/measuringFps=false/);
});
test('road overlays avoid redundant passes and use near-only bounded tessellation',()=>{
 const p=read('countryside-props.mjs');
 assert.match(p,/forceSinglePass:true/);
 assert.match(p,/if\(t\.lod===0\)scenicRibbons/);
 assert.match(p,/Math\.ceil\(length\/\(length>60\?4:2\)\)\),cols=5/);
 assert.match(p,/if\(!indices\.length\)continue/);
});
