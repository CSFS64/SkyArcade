import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const matcher=html.match(/<script id="launcherDevice">([\s\S]+?)<\/script>/)[1];
const welcome=readFileSync(new URL('../public/preload/welcome.js',import.meta.url),'utf8');
function match(navigator){
 const document={documentElement:{dataset:{}}};
 runInNewContext(matcher,{navigator,document});
 return document.documentElement.dataset.skyDevice==='mobile';
}
test('launcher uses device signals, not view width or touch alone',()=>{
 for(const n of [
  {userAgent:'Mozilla/5.0 (Linux; Android 15; Pixel) Mobile'},
  {userAgent:'Mozilla/5.0 Mobile Safari'},
  {userAgent:'Mozilla/5.0 (Linux; Android 15; large tablet)'},
  {userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'},
  {userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/604',platform:'MacIntel',maxTouchPoints:5},
  {userAgent:'Mozilla/5.0 (X11; Linux x86_64) Chrome/143',userAgentData:{mobile:false,platform:'Android'}},
 ])assert.equal(match(n),true);
 for(const n of [
  {userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/143',platform:'Win32',maxTouchPoints:10},
  {userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/604',platform:'MacIntel',maxTouchPoints:0},
  {userAgent:'Mozilla/5.0 (X11; Linux x86_64) Chrome/143',maxTouchPoints:4},
 ])assert.equal(match(n),false);
});
test('a mobile launch exits before service worker, cache and media work',()=>{
 const nodes={resourceGate:{dataset:{}},packCompatibility:{hidden:true},packCompatibilityTitle:{},packCompatibilityText:{}};
 const document={documentElement:{dataset:{skyDevice:'mobile'}},getElementById:id=>nodes[id],addEventListener(){}};
 const navigator={get serviceWorker(){throw Error('Unexpected cache setup for a mobile device')}};
 runInNewContext(welcome,{document,navigator,setInterval:()=>0,clearInterval(){}});
 assert.equal(nodes.resourceGate.dataset.compatibility,'blocked');
 assert.equal(nodes.packCompatibility.hidden,false);
 assert.match(nodes.packCompatibilityTitle.textContent,/手机或平板/);
});
