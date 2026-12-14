// Dumps every original house variant (the game's own parameters) for the Blender kit build.
//   node scripts/blender/kit-specs.mjs /tmp/kit-specs.json
//   python3.13 scripts/blender/village-kit.py /tmp/kit-specs.json /tmp/village-kit-raw.glb   (pip install bpy; Python 3.13)
//   npx @gltf-transform/cli meshopt /tmp/village-kit-raw.glb public/assets/models/village-kit/village-kit.glb --level high
//   node scripts/blender/kit-footprints.mjs   (footprints for the settlement layout)
import {writeFileSync} from 'node:fs';
import {FAMILIES,originalVariant} from '../../public/village-visual.mjs';
import {SETTLEMENT_ASSETS} from '../../public/settlement-catalog.mjs';
const variants=[];for(let f=0;f<FAMILIES.length;f++)for(let i=0;i<6;i++)for(const c of [false,true])variants.push(originalVariant(f,i,c));
writeFileSync(process.argv[2]||'kit-specs.json',JSON.stringify({families:FAMILIES,variants,settlement:SETTLEMENT_ASSETS}));
console.log(variants.length,'house variants,',SETTLEMENT_ASSETS.length,'settlement assets');
