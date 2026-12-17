import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatRank} from '../public/mission-ui.mjs';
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

test('explicit logout is available before admission and in the flight menu',()=>{
 const html=read('public/index.html'),ui=read('public/mission-ui.mjs'),main=read('public/main.mjs'),server=read('server.mjs');
 assert.doesNotMatch(html,/切换账号/);
 for(const id of ['accountLogout','flightLogout'])assert.match(html,new RegExp('id="'+id+'"[^>]*>退出登录</button>'));
 assert.match(ui,/await api\('\/api\/account\/logout',\{\}\)/);
 assert.match(ui,/saveToken\(null\);account=null/);
 assert.match(ui,/if\(admitted\)\{onLogout\(\);return;\}/);
 assert.match(main,/onLogout:\(\)=>\{joined=false;clearInterval\(netTimer\);location.reload\(\);\}/);
 assert.match(server,/if\(!rotateAccountSession\(p.id,'logout',supplied\)\)return invalidSession/);
 assert.match(server,/stopPlayer\(p.id\);groundStation.leaveBrowser\(req,res,p.id\);return json\(res,200/);
});

test('rank display caps only the rank, not the score',()=>{
 for(const [n,label] of [[1,'01'],[10,'10'],[998,'998'],[999,'999'],[1000,'999+'],[123456,'999+'],[null,'—']])assert.equal(formatRank(n),label);
 const ui=read('public/mission-ui.mjs');
 assert.ok(ui.includes('[formatRank(p.rank),p.name,String(p.points)]'));
 assert.ok(ui.includes('formatRank(r.own?.rank)'));
 assert.ok(ui.includes('String(r.own.points)'));
});
test('flight menu and ranking share the same top and hide the left scrollbar',()=>{
 const css=read('public/style.css');
 const shell=css.match(/#overlay\[data-page="flight"\] \.menu-shell\{align-self:flex-start[^}]+\}/)[0];
 assert.ok(shell.includes('margin-top:var(--flight-menu-top)'));
 assert.ok(shell.includes('scrollbar-width:none'));
 assert.ok(css.includes('#overlay[data-page="flight"] .menu-shell::-webkit-scrollbar{display:none'));
 assert.ok(css.includes('#overlay[data-page="flight"] #leaderboard{top:var(--flight-menu-top)'));
});
