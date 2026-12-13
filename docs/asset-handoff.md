# SkyArcade scenery asset handoff

The audited buildings, vegetation, yard props and surface maps are tracked in Git, except source files over 100 MiB. The original `pine_tree_01/pine_tree_01.bin` is supplied separately in ZIP parts (each containing `chunk.bin` and `manifest.json`). Its glTF and textures are in Git. Do not rename or concatenate the ZIP containers themselves.

From a clone's root, run the separately supplied Python 3 helper:

```
py -3 PATH_TO_PACKS/skyarcade_asset_handoff.py --restore PATH_TO_PACKS
npm ci
npm run assets:check
```

The helper validates the individual chunk SHA-256 hashes and complete file SHA-256. Alternatively, `npm run assets` fetches the original Poly Haven tree assets and base textures using the existing installer. Browser visual validation remains separate.

## Asset credits

- Building GLBs: original Sketchfab exports under the CC BY licenses recorded in [building-credits.html](../public/building-credits.html). See that page for model titles, creators, source links and license links. This handoff does not modify model files. Existing render-time scaling and instancing are retained.
- Poly Haven vegetation, yard models and materials: CC0, see https://polyhaven.com/license and [SCENERY_ASSETS.md](../SCENERY_ASSETS.md). Original model folders retain the source asset identifiers. Ground detail maps: aerial_grass_rock.
- AmbientCG road maps: CC0, see https://ambientcg.com/ and the source links in SCENERY_ASSETS.md.
- `island-art.jpg`: locally generated fictional landscape artwork, documented in [assets README](../public/assets/README.txt).
- `waternormals.jpg`: Three.js r180 example texture, source https://github.com/mrdoob/three.js/blob/r180/examples/textures/waternormals.jpg ; upstream repository license https://github.com/mrdoob/three.js/blob/r180/LICENSE.
- Vehicle model credits remain in [vehicle-art.mjs](../public/vehicle-art.mjs).

The original licenses and attribution must be retained. Optional menu audio/video and the unverified `ground-rough.jpg` are not published by this handoff.

### Three.js upstream MIT notice

The MIT License

Copyright (c) 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
