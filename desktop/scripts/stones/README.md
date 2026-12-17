# 桌面缸石材、器物与缸壳材质

## 重建

从仓库根运行，使用系统 Python 3.13、Node、仓库的 three 和可用的 OpenGL 3.3 上下文。雕刻、减面、展开和烘焙由 Python、xatlas 与无窗口 ModernGL 完成，不启动 Blender。首次换机可用 `python -m pip install --target .tmp/stones/lib -r desktop/scripts/stones/requirements.txt` 安装依赖。构建脚本会自动加载这一路径。

```powershell
python -X utf8 desktop/scripts/stones/build.py
```

- [sources.json](sources.json) 锁定 48 份原件的下载链接与 MD5。原件缓存位于 `desktop/.assets-src/stones/`，齐备后可离线重建。中间网格与单张样片放在 `.tmp/stones/`。
- 可在命令末尾加资产名，例如 `stone_seiryu_1 prop_bridge`。省略名称时按青龙石、缸壳、苔石峰、板岩与小石、园林组顺序生成，最后汇总审片、清单和实测表。
- 添加 `--verify` 复查原件与成品，重新渲染审片，跳过雕刻与烘焙。用 `node desktop/scripts/stones/validate.mjs` 可单独用 Three.js GLTFLoader 读取中模和远景版。
- 交付路径为 `desktop/public/assets/models/<名称>/` 和 `desktop/public/assets/textures/<名称>/`。公共清单与公共构建脚本归主代理。请单独调用本目录的构建入口，旧的 Poly Haven 同名下载器无法直接消费这些派生资产名。

## 摆放

[每件的米制尺寸、面数、线性亮度和粗糙度实测表](measurements.md) · [逐件来源清单](assets.manifest.json)

模型为米，向上为 +Y，向前为 +Z，最低点为 y=0。下表倍率乘以 `1 / 0.26` 后用于缸内场景。四张贴图按契约命名，硬景 ORM 的蓝通道始终存 cavity。模型用 `loadModel(name, { lod: true })`，平铺材质用 `loadSurface(name)`。目前公共模型加载器只读前三张，硬景高度图随包提供。

| 资产 | 建议倍率 | 使用 |
|---|---|---|
| stone_seiryu_1 | 1.0 | 宽 0.91、高 1.19 单位，主峰 |
| stone_seiryu_2、3 | 0.85–1.0 | 分别右倾、左倾，错开前后景深 |
| stone_seiryu_4、5 | 0.75–1.0 | 两侧低卧 |
| stone_moss_1…4 | 0.85–1.05 | 峰高依次 1.27、1.04、0.84、0.67，底部建议埋入 0.05–0.12 单位 |
| stone_slate_1…3 | 0.8–1.1 | 板岩断层，避免把最薄的尖端悬空 |
| stone_rubble、stone_river | 0.65–1.0 | 分别是六块和八块的单网格组合，底部可下沉 0.01–0.02 单位 |
| stone_taihu_1、2 | 1.0 | 高 1.14 和 0.94，主要通孔朝前 |
| prop_bridge | 1.0 | 全跨度约 1.4，拱顶中心离地 0.515，建议桥脚沉入不超过 0.04 单位 |
| prop_porcelain | 1.0–1.15 | 口朝左前，倾倒姿态已烘入顶点。以当地砂面为基准下沉 0.10–0.13 单位形成半埋，无内置假砂面 |

- 每件石材的 `<name>_spheres.json` 是 `[{center:[x,y,z],radius}]`。把球心变换到世界空间，半径乘物件总缩放。青龙石、苔石与板岩各 25 球，碎石与卵石各 24 球，太湖石分别为 24、18 球。覆盖检查使用中模顶点、三角形面心和实心体素采样。球是保守近似，会比石体略鼓，孔边可通过区域也会缩窄。
- 苔石 `<name>_anchors.json` 是 `[{position:[x,y,z],normal:[x,y,z],scale}]`，依次 54、54、54、48 个。位置为米，方向为模型法线，scale 是相对苔簇尺寸的无量纲倍率。选择了朝上且局部凹陷较明显的点，组合成山时需剔除被邻石挡住的点。
- `prop_bridge_passage.json` 给出米制中心线端点、椭圆半轴及鱼群接口的 c、n、w、h、len。c 是中心，n 为穿行方向，w、h 为椭圆全宽高，len 为半长。转为世界空间时将 c、n 转为 Vector3，n 只旋转并归一化，三个长度同模型缩放。
- 四种木皮、两种烤漆和全部模型金属度为 0。拉丝沿 U，建议黑色阳极氧化表面金属度从 0.3 起调，银色从 0.95 起调。木纹方向为橡木沿 V，红木、胡桃木、白蜡木沿 U。红木原件是 Poly Haven 的 rosewood_veneer_02（一米见方整板，没有镜像拼花），按酸枝擦漆重定色；缸型里逐件错开取料位置（ming.js 的 DOOR 与 joiner 的 pieces），不要再按柜门宽度对齐整周期。

## 来源、审片与限制

[Poly Haven 许可](https://polyhaven.com/license) 与 [ambientCG 许可](https://docs.ambientcg.com/license/) 均为 CC0。岩面与木皮使用 Poly Haven 的 Diffuse、OpenGL Normal、ARM 和 Displacement。青龙石白筋按扫描 AO 和高度图的局部深沟提取，所有通道沿同一个形变场转向。雕刻石形与拱桥为自建几何，青花器型、缠枝莲纹样和开片均为本项目原创。拉丝采用 ambientCG Metal009、Metal011 的金属划痕，烤漆采用 Metal027、Metal029 的粉末涂层微结构，分别重做色调与粗糙度。黑铝、银铝和柜门漆是材质拟合，未对具体产品做实测标定。

[青龙石与碎石](../../../docs/desktop-phase1/stones/seiryu.jpg) · [苔石、板岩与卵石](../../../docs/desktop-phase1/stones/mountains.jpg) · [园林器物与太湖石](../../../docs/desktop-phase1/stones/garden.jpg) · [缸体材质](../../../docs/desktop-phase1/stones/surfaces.jpg)

审片从磁盘读取交付网格与贴图，在独立灯棚检查整体和 2.46 倍局部。画面不包含水、玻璃、鱼群、场景光照或 BC 压缩。局部放大能看出板岩薄边较锐、部分岩面投影交界处细纹变软，桥栏和青花边饰节奏偏整齐，罐内壁细节比外壁少。金属方向性高光还取决于场景着色器。实际九缸摆放、鱼群穿行和运行时性能由场景端复核。
