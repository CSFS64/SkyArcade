import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('account page gates renderer initialization and performance test after entry',()=>{
 const html=read('public/index.html'),main=read('public/main.mjs'),media=read('public/menu-media.mjs');
 const auth=html.indexOf('id="accountPage"'),check=html.indexOf('id="videoPreflight"'),flight=html.indexOf('id="flightPreparation"');
 assert.ok(auth>0&&auth<check&&check<flight);assert.match(html,/id="videoPreflight" hidden/);assert.match(html,/id="flightPreparation" hidden/);
 assert.doesNotMatch(html.slice(flight,html.indexOf('id="leaderboard"')),/id="accountPassword"/);
 const startup=main.slice(main.indexOf('await menuMedia.waitForEntry();'));
 assert.ok(startup.indexOf('await missionUI.waitForAdmission()')<startup.indexOf('initWorld(health.world)'));
 assert.ok(startup.indexOf('await missionUI.waitForAdmission()')<startup.indexOf('await checkVideoBeforeJoin()'));
 assert.match(media,/overlay.dataset.page='account'/);assert.match(main,/!missionUI.admitted\(\)/);
});
test('ranking is not a generic section or filled card',()=>{
 const html=read('public/index.html'),css=read('public/style.css');
 assert.match(html,/<div id="leaderboard" hidden/);
 const rule=css.match(/#leaderboard\{[^}]+\}/)[0];for(const p of ['background:none','border:0','border-radius:0','box-shadow:none','padding:0'])assert.ok(rule.includes(p),p);
 assert.doesNotMatch(html,/<section id="leaderboard"/);
});
