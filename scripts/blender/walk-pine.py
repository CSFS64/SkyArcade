"""Extract one standalone Poly Haven pine for walking. Run Blender from repo root.
Pass the original pine_sapling_small 1K glTF path after --, with its textures and bin.
"""
import sys
from pathlib import Path
import bpy

models = Path("public/assets/models").resolve()
source = Path(sys.argv[sys.argv.index("--") + 1]).resolve() if "--" in sys.argv else (
    models / "pine_sapling_small/tree.gltf"
)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
bpy.ops.object.select_all(action='DESELECT')
tree = bpy.data.objects['pine_sapling_small_a']
tree.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(models / "village-kit/pine.glb"),
    export_format='GLB', use_selection=True,
)
