# Summer Nostalgic Realism · 夏日怀旧现实主义

SkyArcade 的地面视角表现一座仍然有人生活的东欧小镇。路边的草已经晒黄，树下有人种花，球场还在用，街上却很安静。从楼门走到镇外，视野逐渐打开，应该能在住宅之间望见大块天空。保留原有天光、云层、街道尺度和农田边界。怀旧感来自生活的痕迹和留白，避免做旧滤镜、废墟、浓雾和过饱和的绿。

## 参观与画质

在仓库根目录运行 `npm ci` 和 `npm run start:visit`。打开 [随机定居点](http://127.0.0.1:5180/) 或 [默认地图的小镇商店](http://127.0.0.1:5180/?visit=market)。按 R 换地点，Esc 暂停。飞行入口仍在 [/fly](http://127.0.0.1:5180/fly)。

暂停面板提供自动、高、中、低四种地面细节设置。默认自动，根据动态分辨率调整近景材质、草叶数量及花草、细节模型的可见距离。高档草叶和三叶草的最远距离分别为 26 米、16 米。画质选择保存在本机，独立于飞行设置。各档位共用世界时间、路网、建筑、树木点位及通行判定。

## 生成与维护

- `summer-surfaces.mjs` 沿用地形纹理数组和法线贴图，在世界坐标中混合草、土和碎石。道路的修补只用于普通沥青。路面仍应连续可用。
- `village-life.mjs` 先登记建筑、出入口、道路和已有设施，再检查花坛、自行车和踩踏路径。尽量缩短从庭院设施到通道的路程，遇到围栏、陡坡或穿越车道时跳过。树根和小径边缘以厘米级网格起伏表现，基础地形与飞行碰撞保持原样。
- `walk-grass.mjs` 按八米方块做视锥剔除。高度和覆盖率在脚边采样，行走时复用重叠区域。路面、菜地、楼房和车辆下方避让，树下减量。风以真实秒计时，服务器的时间倍率只影响昼夜等原有世界时间逻辑。
- `street-art.mjs` 使用墙面、门廊和阳台开间定位细节。增添新型号时核对 Blender 中的楼层高度和开间，保持楼门与台阶可达。窗框颜色和各户窗帘通过共享材质变化。
- `scenery.mjs` 在低地和较高的庭院阔叶树中选取一部分作为近景柳树。共用杨树的枝叶纹理和现有阔叶树实例名额。远景继续使用原阔叶树替身。幼树作为稀疏的近景植被，不改变林线。

## 实机观察

从小镇商店沿路肩步行，在围栏、楼门和儿童场地附近看草是否穿过硬地。转身观察树荫下的长椅、窗户和停放车辆，再走向镇外，检查远处农田和天空是否仍然开阔。切换画质并沿原路返回，检查植被切换和地面接缝。

以下截图来自早期版本，使用固定机位、上午光照，隐藏了界面。建筑内部只做窗后景深展示。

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
blender -b --python-exit-code 1 -P scripts/blender/walk-poplar-birch.py -- --willow
blender -b --python-exit-code 1 -P scripts/blender/walk-tree.py
blender -b --python-exit-code 1 -P scripts/blender/walk-pine.py -- path/to/pine_sapling_small.gltf
```

树木基于 Poly Haven 的 [tree_small_02](https://polyhaven.com/a/tree_small_02) 与 [pine_sapling_small](https://polyhaven.com/a/pine_sapling_small) 1K glTF。重新导出松树时需下载原始 glTF 及关联文件。

庭院资源取自 [Poly Haven](https://polyhaven.com/) 的 1K glTF，按原始名称存放于 public/assets/models。新增资源为 Barrel_01、barrel_03、propane_tank、plastic_monobloc_chair_01、wooden_picnic_table、metal_trash_can、wooden_ladder、watering_can_metal_01、nettle_plant、weed_plant_02、dandelion_01 和 shrub_04。以上 Poly Haven 资产采用 [CC0](https://polyhaven.com/license)。
