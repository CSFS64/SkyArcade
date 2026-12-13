import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// WebGL guarantees only 16 texture units per fragment shader (common on Windows/ANGLE). The terrain material
// also uses the normal map, the environment map and three CSM shadow cascades (5 units), so its own
// samplers must stay well below 11; exceeding the limit makes the whole ground fail to compile.
test('terrain shader stays within 16 texture units',()=>{
 const src=readFileSync(new URL('../public/stream-terrain.mjs',import.meta.url),'utf8');
 const own=new Set(src.match(/uniform\s+(?:highp\s+)?sampler2D(?:Array)?\s+\w+/g)?.map(s=>s.split(/\s+/).at(-1)));
 assert.ok(own.size+5<=14,`terrain uses ${own.size} own samplers + 5 built-in`);
});
