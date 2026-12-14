# 定居点第一人称街景

在仓库根目录运行 `npm ci` 和 `npm run start:visit`。打开 [小镇商店](http://127.0.0.1:5180/?visit=market) 可直接进入默认地图的示例街区。按 R 随机换定居点，Esc 暂停。以下为 Chromium 游戏画布截图，使用固定机位和上午光照，隐藏了界面。建筑内部目前只做窗后景深展示。

## 食品店
![食品店](market.png)

## 木屋与院门
![木屋](house.png)

## 公寓
![公寓](apartments.png)

## 美术来源与重建

街景模块在 Blender 4.3 中生成。游览用的成品 GLB 和庭院资源已随分支提交，正常运行无需 Blender。重建街景需 Python、Pillow 和 DejaVu Sans 字体。

```sh
python scripts/blender/street_atlas.py print.jpg
blender -b --python-exit-code 1 -P scripts/blender/street-kit.py -- print.jpg public/assets/models/village-kit/street.glb
blender -b --python-exit-code 1 -P scripts/blender/walk-tree.py
blender -b --python-exit-code 1 -P scripts/blender/walk-pine.py -- path/to/pine_sapling_small.gltf
```

树木基于 Poly Haven 的 [tree_small_02](https://polyhaven.com/a/tree_small_02) 与 [pine_sapling_small](https://polyhaven.com/a/pine_sapling_small) 1K glTF。重新导出松树时需下载原始 glTF 及关联文件。

庭院资源取自 [Poly Haven](https://polyhaven.com/) 的 1K glTF，按原始名称存放于 public/assets/models。新增资源为 Barrel_01、barrel_03、propane_tank、plastic_monobloc_chair_01、wooden_picnic_table、metal_trash_can、wooden_ladder、watering_can_metal_01、nettle_plant、weed_plant_02、dandelion_01 和 shrub_04。以上 Poly Haven 资产采用 [CC0](https://polyhaven.com/license)。
