import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {installDialogDismiss} from '../public/hud-compass.mjs';
test('all IDs are unique and the controller palette select is separate from the OSD',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),main=readFileSync(new URL('../public/main.mjs',import.meta.url),'utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 assert.match(html,/<select id="thermalPalette"[^>]*>/);assert.match(html,/<span id="thermalPaletteLabel">/);
 assert.match(main,/writeText\('thermalPaletteLabel',info.label\)/);
 for(const d of html.matchAll(/<dialog\b[^>]*>[\s\S]*?<\/dialog>/g))assert.match(d[0],/data-settings-close/);
 assert.match(html,/id="hudLayoutClose"/);
});
test('dialog dismissal requires deliberate backdrop press and release or the close button',()=>{
 const handlers={},button={addEventListener(k,fn){handlers.button=fn;}},dialog={querySelector(){return button;},addEventListener(k,fn){handlers[k]=fn;},getBoundingClientRect(){return {left:100,right:300,top:100,bottom:300};}};
 let closed=0;installDialogDismiss(dialog,()=>closed++);
 const fire=(kind,target,x,y,pointerId=1,btn=0)=>handlers[kind]({target,clientX:x,clientY:y,pointerId,button:btn,preventDefault(){}});
 fire('pointerdown',{},150,150);fire('pointerup',dialog,20,20);assert.equal(closed,0);
 fire('pointerdown',dialog,150,150);fire('pointerup',dialog,150,150);assert.equal(closed,0);
 fire('pointerdown',dialog,20,20,1,2);fire('pointerup',dialog,20,20);assert.equal(closed,0);
 fire('pointerdown',dialog,20,20);handlers.pointercancel();fire('pointerup',dialog,20,20);assert.equal(closed,0);
 fire('pointerdown',dialog,20,20);fire('pointerup',dialog,20,20);assert.equal(closed,1);
 handlers.button();assert.equal(closed,2);
});
