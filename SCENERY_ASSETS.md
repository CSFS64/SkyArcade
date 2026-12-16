# Optional building art
Run npm run assets:grounded for CC0 Poly Haven surfaces. Run npm run assets:buildings for the five CC BY Sketchfab models, or npm run test:scenery for both installers and the normal test suite. Normal npm test is offline.
Sketchfab's official download endpoint requires user authorization. Set SKETCHFAB_ACCESS_TOKEN in the local process environment to a valid OAuth access token; do not paste credentials into chat or commit them. The installer uses the official model endpoint, checks download permission and attribution license, and accepts the direct GLB export only. No token is sent to the media host. If no authorized token or GLB export is available, download the GLB from the author page and place it in public/assets/models/buildings under the exact following filename:
- brick-house.glb
- wood-house.glb
- farm-house.glb
- apartment-small.glb
- apartment-block.glb
See public/building-credits.html (also served at /building-credits.html) for model links and credits. Verify the source license when downloading. The visual test requires all five valid models; it fails explicitly instead of substituting old houses. Near tiles use the original geometry and distant tiles use conservative source-mesh simplification, preserving source geometry when simplification is unsafe. Per-asset target dimensions are provisional until the actual files have been visually calibrated. Model files are ignored by Git. This branch does not add a cross-map road network.

The grounded installer also caches optional 1K Poly Haven normal and roughness maps for worn_asphalt, gravel_concrete, gravel_road, grass_path_2, and weathered_planks (CC0). Each settlement varies its decorative street lengths, offsets, bends, lot spacing, and visual density independently. No real-world map data is used.

Optional CC0 courtyard models are fetched by assets:grounded from Poly Haven: shrub_01, shrub_02, planter_box_01, planter_box_02, wooden_bucket_01, wooden_crate_01, wooden_crate_02, painted_wooden_bench. The old_stone_wall material is used for visual building footings. Models outside the detail budget are logged and skipped. Visual grounding uses the active terrain LOD; no obstacle physics is added by this revision.

Original fictional architectural art: 48 shared visual variants in four coherent material families (normal and compound). Existing imported models remain in the mix. The new CC0 facade textures are painted_plaster_wall, brick_wall_003, roof_tiles and corrugated_iron, downloaded by assets:grounded. Appearance-only; existing fictional street and placement logic is unchanged. Reference: https://skanzen.hu/en/skanzen/exhibitions/the-permanent-exhibition and https://muzeeaerliber.ro/en/museums/the-museum-of-the-peasant-household-from-enisala/ (architectural materials and visual ensemble, not map reconstruction).

Visual refinement: original roofs use eave-aligned physical UVs, closed overhangs and fascia; facade and roof color variation is restrained and deterministic. Window frames, sills and glazing retain their appearance in distant LOD. Compound footing avoids a single oversized rectangular plinth. These are appearance-only changes; no new layout or obstacle physics.

Original model refinements: subtle vertex-color wall-base shading on subdivided wall geometry, UV dimensions determined by face normals, and a separate distant mesh retaining roofs, walls, glazed windows, doors and major trim while dropping subpixel backing and window details. No placement or gameplay changes.

Rendering integration: original-art variants share facade/roof materials and preserve variation in vertex colors, visible foundation strips follow each original wall base independently, and existing surface overlays feather their edges. Static scenery materials share the terrain's visual cloud shading. These changes do not alter settlement placement, map topology, collision, or game simulation. Actual browser shader and frame rate acceptance remain required.

## Acceptance checks
Run `npm run assets:check` for a local offline inventory of required GLB, JPEG and glTF assets and their dependencies, followed by `npm test`. This does not certify texture decoding or appearance. Start the server and open `/art-inspector.html` to inspect individual assets against a neutral background, compare original model LODs, and see missing texture warnings without creating a flight session. The preview is not an in-world screenshot or performance test. No map topology, scenery positions, or simulation behavior changes in this revision. Do not treat the candidate as visually accepted until the local files and browser output have been inspected.

## Asset delivery inspection (2026-12-12)
The supplied archive contents were independently examined: all five GLB JSON chunks, 11 glTF manifests, associated external file names and declared buffer lengths, and 35 JPEG files. No missing external dependencies or short declared buffers were found. JPEGs were opened and structurally verified with Pillow. This is a file-level inspection, not proof of browser decoding or visual acceptance.

| Asset | Source triangles | Primitives | Materials |
|---|---:|---:|---:|
| apartment-block | 4554 | 7 | 7 |
| apartment-small | 3897 | 1 | 1 |
| brick-house | 1889 | 34 | 13 |
| farm-house | 4318 | 73 | 3 |
| wood-house | 4492 | 33 | 7 |
| pine_tree_01 | 17182252 | 12 | 6 |
| tree_small_02 | 2062487 | 3 | 3 |
| grass_medium_01 | 24730 | 17 | 1 |
| shrub_01 | 156012 | 1 | 1 |
| shrub_02 | 27254 | 4 | 1 |

The offline checker now distinguishes source mesh complexity warnings from invalid or missing files, and checks the declared external buffer length. Run `npm run assets:check -- --json` for structured diagnostics. The independent model inspector stops drawing when hidden and reports WebGL context loss. No settlement geometry, navigation, collision or game simulation changes were made in this inspection revision. Whole-scene visual acceptance remains unverified.

## Material harmonization
Measured median color of the supplied JPEG albedo maps informs relative texture luminance in the terrain shader. Existing procedural color masks remain unchanged; photographic details no longer replace the base palette with raw brown/gray tones. Original facade materials use a restrained tint in linear color space instead of multiplying full paint colors by already-colored textures. Imported mesh tint is restrained. No real-world geographic data, layout changes, collision or flight simulation changes. Browser visual validation remains required.

## Settlement V2 — fictional visual scenery candidate
The decorative layout now varies secondary street bends and frontage, uses individual plot masks instead of continuous uniform yard bands, adds rear garden strips and front courtyard color, and builds more varied decorative fences. Garden trees reuse the existing deciduous impostor/LOD renderer and its detail budget; no extra full-detail source mesh budget is allocated. The candidate retains the five required local GLB assets and existing material and yard asset paths. The supplied archives are local inputs and are not committed to Git. No external geographic data or flight physics changes. The map-wide road network is unchanged. The existing tile-based streaming interface remains intact. Browser appearance and frame rate must still be evaluated locally.

## Cross-tile scenic roads
Deterministic fictional road surface ribbons share edge portals across adjacent tiles. East-west ribbons and selected north-south connections use the existing terrain material mask; where a village is present they overlap the existing central street at an end. Roads remain visual scenery only, use a bounded per-world spatial cache, and reuse the existing forest/grass road suppression. Custom tile edges are excluded and road paint fades at water; bridges and terrain grading are not implemented. No new model downloads, road collision, vehicle navigation or flight changes. Browser visual and performance checks remain required.

## Road material update
Run `npm run assets:roads` to install the six CC0 road assets (four Poly Haven materials and two ambientCG archives). The same installer runs as part of `npm run assets:grounded`. JPG color, normal and roughness maps plus opacity for the damage atlas. Road007 uses 2K; remaining maps use 1K where available. Sources: https://ambientcg.com/view?id=Road007 ; https://ambientcg.com/view?id=AsphaltDamageSet001 ; https://polyhaven.com/a/clean_asphalt ; https://polyhaven.com/a/road_damaged_clean ; https://polyhaven.com/a/cracked_concrete ; https://polyhaven.com/a/gravel_concrete_03 . Near and middle visual tiles add batched road ribbons with path-local UVs; distant tiles retain terrain masks. Sparse alpha-masked damage atlas patches on worn asphalt. Download and browser visual checks must be performed locally. No flight or collision changes.

## Lightweight road rendering and temporary performance readout
Transparent double-sided road overlays now request one render pass, local ribbons use 2 m longitudinal subdivisions and five lateral vertices, and decorative textured overlays are limited to near tiles. Middle/far roads retain baked terrain masks; detailed road paint and PBR maps are near-only. Empty ribbon geometry is skipped. Normal flight shows measured scene FPS, presented video FPS and current displayed frame age (ms) without opening the full diagnostics; the existing 720p/30 fps baseline is unchanged. Measurements are local, not a benchmark. Browser visual and performance checks remain necessary.

## Building render batching
Imported static building parts with the same material identity and compatible geometry attributes are merged after local transforms are baked into geometry. Transparent, mirrored, partial-range and incompatible geometry remains separate. Both near and existing simplified LODs retain their geometry, textures, UVs and materials; unused source buffers are released. Per-house transform matrices and tint values are computed once per tile instead of once per material batch. Console loading messages show original part count, merged count and LOD count. These changes target draw calls and tile generation work, not architectural placement. The actual five GLB files and browser FPS must be checked locally; no guaranteed draw-call reduction or speedup is claimed.

## Optional civilian background vehicle art
`npm run assets:vehicles` installs five CC0 static GLBs from Mint's direct artifact CDN. Five additional individually licensed Sketchfab models are optional and require the existing `SKETCHFAB_ACCESS_TOKEN` or manual uncompressed GLB exports. Credits (including source page, author, license) are in `public/vehicle-art.mjs`. The source catalogue lists: Realistic Modern Car, Gray Station Wagon, Compact Cargo Van, Cargo Lorry, Day Cab Semi Truck (Mint, CC0); LADA VAZ 2107 (dograaman999), Trinity '03 and LCT 3000 '95 (Daniel Zhabotinsky), Low Poly Truck Game Ready (sansarsarda), MAN TGX 2010 V8 (DevPoly3D), each subject to verified current CC BY download status. Generic Passenger Car Pack by Comrade1280 (https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5, CC BY 4.0) is not imported as a single vehicle because it contains multiple models; separate exports need individual calibration. Optional art loads after the near terrain initialization and is skipped if absent or above 24k source triangles/8 material batches. At most 12 local decorative instances, no shadows, local display animation only. No gameplay entities or vehicle physics/networking. Actual model orientation, appearance, downloads and browser performance require local verification.

## Ambient traffic continuity update
Local fictional scenery strips connect at matching endpoints, including the central village street. Decorative cars retain their model and movement state through connected strips; a local junction reservation, slow approach, lane spacing and gradual heading changes provide visual traffic behaviour. This is not a complete real-world traffic rules or physics simulator; dead-end cars can wait, arbitrary intersections and signals are not modeled. Wet strips are skipped. Near/mid streaming tiles contribute background art, with distance-based ordered fade and off-view replenishment. The cap is 36 instances and 420k source triangles total; actual visible count depends on installed models and nearby dry roads. No extra assets or dynamic vehicle shadows. Browser visual testing is required for lane turns and frame rate.

### Visual junction lock regression
Only a lane's lead car requests visual junction access. Requests with occupied exit space are not eligible. A car already clearing a junction keeps ownership until it leaves the clearance area; otherwise the longest waiting eligible request wins and keeps its turn. This removes the previous per-frame approach reservation conflict. Regression tests cover three waiting cars, owner retention and blocked exits; full browser motion and genuinely saturated/dead-end layouts still require local testing.

## Shared civilian scenery state
One server-owned decorative traffic simulation runs at 10 Hz; clients only interpolate authoritative snapshots. Nearby active tile neighbourhoods are shared across flights, retained for 20 seconds, bounded to 128 regions and 256 vehicles, with at most four new tiles built per half second. Snapshots publish at 5 Hz and are filtered to a 2.8 km nearby radius, piggybacked on the existing flight response only when the sequence changes. The renderer retains 36 instances and 420k source triangles, with local culling/fade and a small hysteresis margin. No GPU or vehicle physics on the server. Missing art is not substituted. State is in memory and resets on server restart; display timing and culling can differ between clients. Local two-client browser testing and CPU measurement are required.

## Vehicle asset version control
Only licensed GLB files immediately inside `public/assets/models/vehicles/` are eligible for normal Git tracking. Other model folders remain ignored. Keep the original model attribution and license in the vehicle catalogue; verify redistribution rights for manually downloaded exports before committing them. Never commit Sketchfab access tokens or local credentials. Install optional missing exports with `npm run assets:vehicles` before adding GLBs. A model file being present does not guarantee browser acceptance; inspect the browser's vehicle-art loading messages.

### Final vehicle catalogue
The checked-in ten GLBs are the seven Mint CC0 vehicles (including Container Truck and Refrigerated Truck) and three attributed Sketchfab models (LADA 2107, Trinity '03, LCT 3000). The two unwanted old entries Low Poly Truck and MAN TGX are replaced. New Mint source pages: https://mint.gg/free-3d-models/container-truck and https://mint.gg/free-3d-models/refrigerated-truck. With all ten files present, the installer uses the cached local files; no token is needed. Browser acceptance still depends on the existing model budget.

### Vehicle compatibility hotfix
The LADA 2107 uses UV4 for optional ambient occlusion on Details and Details_Transparent. Three r180's stock shader only exposes UV0–UV3. The renderer omits unsupported optional AO only, retaining base, roughness/metallic, normal and emissive textures. Unsupported non-AO maps fail before entering the scene. The raw vehicle part budget is 64 and the final batch budget is 12; same-material transparent static geometry can be batched only in the vehicle loader, with single-pass transparency. Building batching retains its original opaque-only default. Source triangle and aggregate display budgets remain 24k and 420k. Visual verification in the browser is still required. The high-poly shrub_01 remains optional and excluded by the existing yard budget.

### Vehicle WebGL regression and yard fallback
Run `npm start` and open `http://127.0.0.1:5180/vehicle-check.html`. The isolated browser page uses the production vehicle loader and fade shader, draws each of the ten models, and reports shader/link errors, GL errors, missing assets and draw calls. A successful result is PASS: 10/10 vehicles. Run `npm run assets:check` for offline metadata and UV warnings; it does not replace the browser test. UV checks now validate every geometry sharing a material, not just the channel number. The high-poly shrub_01 is replaced at runtime by the budget-approved shrub_02 geometry at shrub_01's configured height when available; no source asset is overwritten. The triangle and batch budgets are unchanged.

## Street furniture, poplars and birches (Blender, first person)

`scripts/blender/street-props.py` builds `public/assets/models/village-kit/props.glb` (meshopt): bin enclosure with steel and plastic containers, playground (swing, slide, roundabout, arch ladder, sandbox with canopy, pull-up bars), lock-up garages (three wall/gate variants), a concrete bus shelter with a tiled mosaic, a war memorial, a village well, benches, a litter urn, a lamp arm for the concrete poles and a free-standing lamp post (cobra heads; the lenses glow at night), a cloth flag that turns downwind and ripples, fallen branches and a stump. AO is baked in Cycles; paint chipping, rust and grime are written into the vertex colour; one material per surface role, UVs in metres.

    python3.13 scripts/blender/street-props.py /tmp/props-raw.glb
    npx @gltf-transform/cli meshopt /tmp/props-raw.glb public/assets/models/village-kit/props.glb --level high

`scripts/blender/walk-poplar-birch.py` builds `poplar.glb` (Lombardy poplar) and `birch.glb` (silver birch with a generated bark texture), leaf cards from the tree_small_02 photograph. Roadside rows and courtyards use them; forests mix in birch.

Ground patches (forecourts, courtyard walks and drives with kerbs, parking, aprons round buildings, playground sand, leaf litter under trees) follow the terrain on a 1 m grid; their edges are broken by noise into soil, leaves and grass. Additional CC0 Poly Haven surfaces: `asphalt_02` (patchAsphalt) and `forest_leaves_02` (litter), 1K colour/normal/roughness.

## Gable murals and fire escapes on panel blocks

`public/assets/surfaces/murals.jpg` is generated by `scripts/murals.py` (original artwork, no external sources): four folk designs in the manner of Ukrainian decorative painting — Petrykivka-style viburnum, sunflowers with swallows, cross-stitch embroidery bands, and a tree of life. About 70 % of the 9–16 storey blocks and a third of the five-storey ones carry one on a gable (village-life `mural` batch); the shader fades the paint, flakes it off to concrete, darkens the panel joints and runs grime down from each floor joint. The other gable may get a steel fire ladder to the roof (hooped cage on tall blocks) or, on the 12/16-storey ones, a switchback escape stair with a door at every floor.

## Crash explosions

Every crash (ground or scenery contact) leaves an explosion in the shared world, modelled on daylight and LWIR footage of large ground explosions: flash, a ~20 m fireball that turns to black soot from the edges, a rolling mushroom cap rising a few hundred metres and drifting with the wind while it pales from black to grey-white and dissolves over 3–5 minutes, a dust stem and a ground-hugging surge, ballistic debris (some trailing smoke, some burning on where it lands), sparks, fires at the wreck that smoke for minutes, fire light on the ground and facades, scorch on the ground and walls.

- Server `crash-events.mjs` keeps each crash for 12 minutes: impact point and velocity, a seed, and the surroundings from the scenery index (`scenery-contact.mjs` `environment`: building footprints as boxes with their real heights, trees, ground type). Clients get new records with the state / step / visit polls and fast-forward late ones from their age.
- `public/crash-sim.mjs` is the deterministic simulation; `public/crash-fx.mjs` draws it in two parts that hand over smoothly. The blast (fireball, soot rolling in, the cap forming: the first ~2–6 s of each puff) is sorted billboards textured with a flipbook rendered offline from a 3D smoke volume (`fx-smoke6a.png`, `fx-smoke6b.png`, `scripts/fx/smoke-flipbook.py`): cauliflower lobes, six-way lit, turbulent fire from the baked temperature. As each puff cools it fades into the ray-marched volume (particles splatted into a 64³ atlas, per-voxel sun/sky/fire light, domain-warped 3D detail noise `fx-noise3d.bin` from `scripts/fx/noise3d.py`, rays ended by the scene depth), which carries the plume, the dust and the fire smoke from then on. Flames at the wreck play a flame flipbook (`fx-flames.png`); debris trails are thin smoke ribbons; fire light falls on ground and facades; scorch is multiplicative. In LWIR both parts write temperature on the same scale.
- The shock front races out at ~230 m/s and slows within a second; the dust it lifts marks the ring, which stops at walls (dust thrown up the wall instead).
- The surroundings shape it: walls stop the fireball and the surge, which climb facades and run along streets and leave a sheltered side; a wall hit burns at the wall foot and on the wall; a roof hit burns on the roof and pours dust off the edges; tree hits burn in the crown; ploughed, stubble, grass, forest, road and paved ground give different dust, building rubble turns it pale grey; slopes carry the surge downhill; water throws white spray.
- All sprites and noise are original and procedural: `scripts/fx/smoke-flipbook.py` (smoke and flames), `scripts/fx/noise3d.py` (`fx-noise3d.bin`), `scripts/fx/noise2d.py` (`fx-noise.png`).
- First-person visit: **B** sets one off where you look (server sweeps the look ray through the scenery), for checking the effect without flying into things.
