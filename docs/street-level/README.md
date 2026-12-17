# Summer Nostalgic Realism · 夏日怀旧现实主义

SkyArcade 的地面视角表现一座仍然有人生活的东欧小镇。路边的草已经晒黄，树下有人种花，球场还在用，街上却很安静。从楼门走到镇外，视野逐渐打开，应该能在住宅之间望见大块天空。保留原有天光、云层、街道尺度和农田边界。怀旧感来自生活的痕迹和留白，避免做旧滤镜、废墟、浓雾和过饱和的绿。

## 参观与画质

在仓库根目录运行 `npm ci` 和 `npm run start:visit`。打开 [城镇 4,5](http://127.0.0.1:5180/?visit=4,5)、[随机定居点](http://127.0.0.1:5180/) 或 [默认地图的小镇商店](http://127.0.0.1:5180/?visit=market)。用 `?visit=横向区块号,纵向区块号` 可重访指定区块，负数也适用。若区块中没有可用的落脚点，会提示实际到达的随机地点。按 R 换地点，Esc 暂停。飞行入口仍在 [/fly](http://127.0.0.1:5180/fly)。

暂停面板提供自动、高、中、低四种地面细节设置。默认自动，根据动态分辨率调整近景材质、草叶数量及花草、细节模型的可见距离。高档草叶和三叶草的最远距离分别为 26 米、16 米。画质选择保存在本机，独立于飞行设置。各档位共用世界时间、路网、建筑、树木点位及通行判定。

## 生成与维护

- `summer-surfaces.mjs` 沿用地形纹理数组和法线贴图，在世界坐标中混合草、土和碎石。老路和院内车道按相同的世界坐标规则混合新旧沥青或混凝土，保留零星裂纹。
- `countryside-layout.mjs` 与 `village-life.mjs` 共用楼前平台、楼门开间和车道尺寸。绿化以真实楼门朝向为准。楼后留出沙地，院门两侧给车辆和行人让道。树干位置同时用于飞行、步行和碰撞。
- `village-life.mjs` 先登记建筑、出入口、道路和已有设施，再检查花坛、自行车和踩踏路径。尽量缩短从庭院设施到通道的路程，遇到围栏、陡坡或穿越车道时跳过。树根和小径边缘以厘米级网格起伏表现，基础地形与飞行碰撞保持原样。
- `walk-grass.mjs` 按八米方块做视锥剔除。高度和覆盖率在脚边采样，行走时复用重叠区域。路面、菜地、楼房和车辆下方避让，树下减量。风以真实秒计时，服务器的时间倍率只影响昼夜等原有世界时间逻辑。
- `street-art.mjs` 使用墙面、门廊和阳台开间定位细节。增添新型号时核对 Blender 中的楼层高度和开间，保持楼门与台阶可达。窗框颜色和各户窗帘通过共享材质变化。
- `scenery.mjs` 在低地和较高的庭院阔叶树中选取一部分作为近景柳树。共用杨树的枝叶纹理和现有阔叶树实例名额。远景继续使用原阔叶树替身。幼树作为稀疏的近景植被，不改变林线。

## 实机观察

从小镇商店沿路肩步行，在围栏、楼门和儿童场地附近看草是否穿过硬地。转身观察树荫下的长椅、窗户和停放车辆，再走向镇外，检查远处农田和天空是否仍然开阔。切换画质并沿原路返回，检查植被切换和地面接缝。

## 人行道与接触阴影

各定居点共用步行模式的铺装和接触阴影规则。人行道按路段长度和宽度铺板，板缝跟随街道转弯，路缘和草地交界处保留少量尘土和苔色。楼前沥青混合新旧路面，草丛避开铺装。

`street-contact.mjs` 在玩家周围 64 米见方的区域复用一张 512 × 512 单通道贴图。楼脚、树根和围栏跟随区块加载，车轮、长椅和秋千支脚等跟随近景实例的选择。阴影随距离淡出，范围根据画质缩放。飞行模式不创建这张贴图。

下图取自 4,5，左侧为 `e6f5dbc`，右侧为更新后的同一机位。使用 Chromium WebGL 软件渲染，固定世界时间 15:10，隐藏界面，画布为 1024 × 576，每次只加载取景区块。截图用于比较近景，完整视距、移动稳定性与帧率以正常游戏为准。

| 更新前 | 更新后 |
| --- | --- |
| ![主街人行道原貌](grounding/walk-before.jpg) | ![沿街道方向铺设的水泥板](grounding/walk.jpg) |
| ![路口斜切的板缝与草丛](grounding/curb-before.jpg) | ![路缘和树荫下的草地](grounding/curb.jpg) |
| ![楼门前的沥青和长椅](grounding/step-before.jpg) | ![台阶两侧的长椅和自行车](grounding/step.jpg) |
| ![原有车底光照](grounding/cars-before.jpg) | ![停放车辆的底盘与轮胎接触阴影](grounding/cars.jpg) |

在 [−8,−5](http://127.0.0.1:5180/?visit=-8,-5) 的乡村街道，同一套规则沿蓝色围栏、院门和长椅生成阴影，保留原有碎石路肩。

![蓝色围栏和乡村长街](grounding/village.jpg)

## 4,5 的近景对照

左侧为 `6dc7fd8`，右侧为 `e6f5dbc`。两组均取自游戏的第一人称画布，世界时间固定在 15:10，分辨率为 1024 × 576。取景时隐藏界面，仅加载 4,5 这个区块，使用 Chromium 的 WebGL 软件渲染。截图适合检查材质和树形，远方景物、移动稳定性和帧率以正常游戏为准。

| 原场景 | 更新后 |
| --- | --- |
| ![树根下的落叶](detail/grass-before.jpg) | ![草皮过渡到露土和落叶](detail/grass.jpg) |
| ![路旁白桦](detail/birch-before.jpg) | ![透过白桦叶簇的天光](detail/birch.jpg) |
| ![五层住宅的入口](detail/wall-before.jpg) | ![窗下的墙板、窗台与入口雨棚](detail/wall.jpg) |
| ![树荫下的长椅](detail/bench-before.jpg) | ![杨树和楼前的草地](detail/bench.jpg) |

- 地表和草叶读取同一张 80 × 80 的移动覆盖图。每格一米，四个通道依次存储干枯度、露土比例、软地面有效标记和草叶密度。高画质下，地表混合在 17 至 29 米之间淡出。更改采样间距或更新周期时，要给窗口移动留出余量。
- 白桦和杨树分别为 15,620 和 15,872 个三角形，仍各用三个材质批次。两种模式使用同一套新模型烘焙远景树。近景的叶簇光照仅在步行时启用。
- 住宅表面以 Blender 模型原点为基准。预制板楼沿用 `settlement-kit.py` 中 `b_panel` 的 3.2 米开间、2.8 米层高与 0.7 米基座。调整窗台、楼梯间或阳台位置时，需同步核对 `village-visual.mjs` 中的雨痕和板缝。金属窗台、刷漆窗框和普通构件共用一个批次。

## 4,5 的夏日下午

以下机位使用默认地图，世界时间固定为 15:10。使用浏览器 WebGL 软件渲染，截取第一人称画布，隐藏界面，保留起点周围 3 × 3 个近景区块。左列为 `ba4b120`（960 × 540），右列为更新后（1280 × 720）。比较树位、地表和光影时以相同的视野为准。截图不用于比较帧率或移动中的抗锯齿效果。

| 原场景 | 更新后 |
| --- | --- |
| ![主街原景](summer/sun-before.jpg) | ![主街尽头的五层楼](summer/sun.jpg) |
| ![游乐场原景](summer/court-before.jpg) | ![白桦、秋千和沙坑](summer/court.jpg) |
| ![供暖管道原景](summer/lane-before.jpg) | ![供暖管道旁的九层楼](summer/lane.jpg) |
| ![村道原景](summer/home-before.jpg) | ![金属围栏与燃气管](summer/home.jpg) |

### 取景位置

用 `?visit=4,5` 进入后，沿初始朝向顺着主街走约 260 米，就能看见第一张图里的五层楼。下表给出相机在默认地图中的米制坐标和离起点的直线距离。沿街步行时需要绕开围栏和楼栋。

| 机位 | X | Z | 离起点约 |
| --- | ---: | ---: | ---: |
| 主街尽头 | 9339 | 11016 | 254 米 |
| 楼门前的长椅 | 9362 | 11015 | 274 米 |
| 楼后游乐场 | 9250 | 11020 | 190 米 |
| 供暖管道 | 9169 | 11305 | 131 米 |
| 白桦和楼门 | 9163 | 11307 | 132 米 |
| 村道 | 8971 | 11162 | 172 米 |
| 镇北院墙 | 9127 | 10872 | 305 米 |

### 从楼门到村道

从供暖管道沿线转过身，能看见楼门前的白桦、窗台上的花和对面楼下的自行车。到了镇北的独立住宅区，屋顶逐渐变低，架空燃气管沿着院墙延伸。

![花坛旁的树荫](summer/bench.jpg)
![白桦和楼门](summer/birch.jpg)
![镇北的院墙](summer/village.jpg)

## 早期记录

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
blender -b --python-exit-code 1 -P scripts/blender/walk-poplar-birch.py
blender -b --python-exit-code 1 -P scripts/blender/walk-poplar-birch.py -- --willow
blender -b --python-exit-code 1 -P scripts/blender/walk-tree.py
blender -b --python-exit-code 1 -P scripts/blender/walk-pine.py -- path/to/pine_sapling_small.gltf
```

树木基于 Poly Haven 的 [tree_small_02](https://polyhaven.com/a/tree_small_02) 与 [pine_sapling_small](https://polyhaven.com/a/pine_sapling_small) 1K glTF。重新导出松树时需下载原始 glTF 及关联文件。

庭院资源取自 [Poly Haven](https://polyhaven.com/) 的 1K glTF，按原始名称存放于 public/assets/models。新增资源为 Barrel_01、barrel_03、propane_tank、plastic_monobloc_chair_01、wooden_picnic_table、metal_trash_can、wooden_ladder、watering_can_metal_01、nettle_plant、weed_plant_02、dandelion_01 和 shrub_04。以上 Poly Haven 资产采用 [CC0](https://polyhaven.com/license)。
