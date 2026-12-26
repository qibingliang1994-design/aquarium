# 并行开发约定（desktop/）

多个代理同时在这个共享检出里工作。先读 [README](README.md) 与 [规格](../docs/desktop-tank-realism-spec.md)，门禁已放行，审查意见见 [review-gemini-3](../docs/desktop-poc-phase0/review-gemini-3.md)，第六节的问题清单各缸都要对照。

## 规则

- 只改自己名下的文件。要动别人的文件，把需求写进最后的交付说明，不要直接改。页面因别人的改动暂时打不开时，等几分钟再试，不要替别人修。
- 不提交、不推送、不建分支、不用 git stash / checkout / reset。不改 `src/`、根目录配置和 `tests/fixtures/`。
- 不启动子代理。
- 实机共用已开着的开发服务 `http://127.0.0.1:5195`（无热更新，不要停它，也不要另开）。改完跑 `python -X utf8 tools/check.py quick <自己的场景> --tag <任务名>`，单独取图用 `tools/shoot.py`，两者都会自动排队。**不跑 `full` 和 `perf`**，由主代理最后统一测。流程见 [README](README.md#开发与验收流程)。
- 临时文件放 `../.tmp/<任务名>/`。注释与文档用中文，沿用现有紧凑写法，文件尽量 < 400 行，换行用 LF。
- 交付前：`npx eslint desktop tests`、自己的单测通过，亲眼看过图。没做到的如实写。

## 单位与坐标

1 单位 = 0.26 m（`dims.js`）。缸内壁 x ±2.265、z ±0.865，水面 y = 1.84，+z 朝前玻璃。室内 9 缸共用同一缸体尺寸。

## 扫描资产格式

`public/assets/models/<name>/`：`<name>.gltf + .bin`（节点变换已烘进顶点，单位米，底面 y = 0，POSITION / NORMAL / TEXCOORD_0），可选 `<name>_lod.gltf`（镜像与体素用，≤ 9000 面）。贴图：

| 文件 | 通道 |
| --- | --- |
| `alb.jpg`（叶片为 `alb.webp`，A = 轮廓） | 去光反照率，sRGB。有效 UV 内线性亮度落在 0.02 至 0.80 |
| `nor.jpg` | 切线法线，OpenGL（+Y 向上），4:4:4 |
| `orm.jpg` | R = AO，G = 粗糙度，B = cavity（硬景）或 thickness（叶片、珊瑚肉质） |
| `hgt.jpg` | 高度，灰度。**硬景也要有** |

来源与授权写进 `assets.manifest.json`，只用 CC0（或已逐件核实可再分发）的资产。原件放 `.assets-src/`，两处都不入 Git，所以必须能由脚本重新生成。

## 材质接口

`gMaterial({ albedo, alpha, normal, rough, ao, cavity, trans, metal, sway, position, prevPosition, twoSided })`，全是 TSL 节点，见 `gbuffer.js`。扫描三件套用 `scanned(asset)`。不许给非光源物件自发光。

## 场景与物件（2026-12-16 起）

- 场景 = `src/scenes/<id>.js` 的纯数据，格式见 `src/scenes/schema.js`，登记在 `scenes/index.js`，按需加载。页面参数 `?scene=<id>`。场景自己的机位写在 `tools/cams/<id>.json`，同名的盖掉 `tools/cams.json` 里的公共机位。
- 资产按目录名引用。`plant_ / moss_ / wood_ / coral_ / coral_rock_ / prop_ / stone_` 前缀自动归类，需要特别着色时在 `library.js` 的 `ASSETS` 登记；水草物种在 `SPECIES`。
- 缸型 = `src/shells/<kind>.js`，导出 `surfaces`（平铺材质名）与 `build(kit)`，件库在 `shells/kit.js`。
- 构建次序：底床 → 硬景 → 占位图 → 苔藓 → 水草 → 背膜（`aquascape.js`）。
- 成片的实例一律用 `batch.js` 的 `batch(几何变体, 实例表, 材质, 逐实例属性, 矩阵)`：同材质的变体合成一个绘制体，每个变体（可带粗细几档）是一段，按折射像单独剔除。不要一个变体建一个 InstancedMesh，瓶颈在 CPU 逐物件的开销。
- 每张折射像只在它占的屏幕矩形里剔除与光栅化（`optics.js` 的 `imageRects`，裁剪框由 `batch.js` 设到 pass 上）。改镜像判定时 JS 的 `mirrorsAt` 要与 WGSL 的 `keepN` 同步改。
- 苔藓：`moss:[{ a:'moss_tuft', on:['main'], n, s, tint }]`，按宿主资产自带的撒布点（沉木 `*_moss.json`、苔石 `*_anchors.json`）贴上去，随宿主移动。
- 水草高度归一后合批，`plants` 行里的高度就是成株高（单位 0.26 m）；有减面版的镜像里自动用减面版。
- 加载资产只走 `assets.js`（由 `main.js` 按 `sceneAssets(def)`、缸型 `surfaces`、`ROOM_SURFACES` 调用），不要在别处另写加载器：验收缓存按这份名单判断改一件资产要重测哪几缸。
- 性能工具遇到环境不安静会直接退出，不要加 `--allow-dirty-env` 凑结论。`tools/waivers.json` 由主代理维护，自己的缸出现新的未过要如实报告，不要自行登记豁免。
- 验收用 `tools/check.py`，它对着自动打的快照测。别对着开发服务器测：别人一改源码，测到的就是混合状态。
- 编辑一律走 `__dt.world.edit(id, patch, { live })`，它负责更新折射代理、静态阴影、体素 GI、避障和时域历史。
- 石材的可选外观写在场景的 `styles`：`tint`；`moss / mossTint / mossUV` 铺苔毯底层；`lite:true` 直视也用减面版（碎石）。
- `plants` 行第 7 项是色调 `[r,g,b]`，同一物种分深浅用它，不必加物种。`moss` 条目用 `spread` 让绒簇运行时撒布，宿主是多件合一的资产时按 `piece` 过滤锚点。
- `bed.grain.shape:'chip'` = 扁碎片（珊瑚砂），`bed.grain.stray` = 白砂里深色杂粒的比例。侧玻璃根部由 `bed.js` 自动补粒，草毯的 `side` 允许一半叶子压在玻璃上。
- 灯面分段写在 `shells/panels.js`，水面反射、波光与焦散共用；背光屏（`backdrop.kind:'screen'`）参与 GI。
- 认家的鱼（`fish/world.js` 的 `HOME_FISH`）守着 `tank.hosts()` 给的海葵位置。
- 水草落位一变，`tools/vein.py` 的主脉描点就要按新的底色图重描（只看 BaseColor，不许看亮度）。
- 会动的物件放 `DYN_LAYER`，并给 `prevPosition`。

## Phase 3：其余 8 个室内缸的分工

| 任务 | 名下文件（只许改这些） |
| --- | --- |
| A 荷兰草缸 | `src/shells/rimless.js` `src/scenes/planted.js` `tools/cams/planted.json` |
| B 珊瑚礁 | `src/shells/reef.js` `src/scenes/reef.js` `tools/cams/reef.json` |
| C 岩组与苔石山 | `src/shells/ada.js` `src/scenes/{iwagumi,donha}.js` `tools/cams/{iwagumi,donha}.json` |
| D 悠然与灰色山脉 | `src/scenes/{yururi,ashy}.js` `tools/cams/{yururi,ashy}.json` |
| E 石庭与园林 | `src/shells/{zen,ming,backdrop}.js` `src/scenes/{pond,garden}.js` `tools/cams/{pond,garden}.json` |
| 主代理 | 其余全部文件，包括 `shells/kit.js` `library.js` `build/**` `assets.js` 与资产产物 |

每个任务另有自己的证据目录 `../docs/desktop-phase3/<场景 id>/`。缸型需要共用件库里没有的零件，写在自己的缸型文件里（`kit` 给了 `add / box / surface / plain`）。

### 做法

1. 先看经典混养的成片 `../docs/desktop-poc-phase0/shots/`，那是画质底线。构图取自 WebGL 版预设 `../src/scenes/presets.js`，缸型取自 `../src/scene/{tank-shells,ming-shell,ada-shell}.js` 与 `../src/scenes/tank-styles.js`，**只取布局意图**，不要照搬坐标：那边的物件是程序生成的，尺寸不同。以真实同类水族缸的样子为准。
2. 资产的原大、建议倍率、种植密度见 `../docs/desktop-phase1/{plants,wood}/README.md`、`scripts/stones/README.md`、`scripts/corals/README.md`；可用名单是 `public/assets/models/` 与 `public/assets/textures/`。水草物种名见 `library.js` 的 `SPECIES`。
3. 先用 1280×720 快速试摆，定稿再出 2560×1440。

### 逐条自查（都来自前几轮审查里真实出过的错）

- 草不穿石穿木，不伸出玻璃；石脚、木脚埋进底床，没有悬空和插片感；鱼不卡在物件里。
- 同种石木重复使用时，朝向、倍率、倾角都错开，看不出是同一件。
- 茎草成丛种、留暗缝，不要排成整齐的墙；前景矮、后景高；大小对比明确，有一个主角。
- 白砂与高光不死白，暗部不死黑；亮度、色温像真实室内照片，颜色不过饱和。
- 水下仰视与 45° 斜视也要看：倒影、侧玻璃、背景里没有破洞、直线硬切和灰块。缸型的框柱宽度与颜色要写进场景的 `edge`，水里往外看才对得上。
- 柜体木纹顺着长边走，玻璃切边、硅胶、五金有真实厚度；灯具与缸沿真的接触，柜子落地。
- 不给非光源物件自发光，不用贴片假造光影。
- 绘制量以经典混养为参照：约 270 株茎草与阔叶、172 块地毯、5900 株针叶草、420 簇苔藓、7.3 万颗底床颗粒，在 4K 下已用到 9.5 ms（上限 10 ms）。明显超过它的要在交付说明里写出来；`bed.grain.n` 已是共用的大头，不要再加。

- 碎石整圈贴地，坡上的要埋深，不能只有一个尖角触地；草毯别种在碎石堆上。
- 无框超白缸（rimless / ada）：玻璃切口透出低铁玻璃的淡青绿，硅胶缝细而半透明，从 `kit.glassEdges` 起步，近看要有真实厚度与微倒角。

### 交付

- `../docs/desktop-phase3/<id>/`：本缸七机位 + 专属机位的 2560×1440 JPG，`README.md` 一页：构图意图、用了什么、还差什么、需要主代理改什么（精确到文件与原因）。公共机位是为经典混养定的，`cam_wood_root / cam_plant_macro / cam_substrate_cut` 在本缸对着空处时，用 `tools/cams/<id>.json` 同名覆盖，意图保持不变（主硬景近景 / 生物微距 / 底床剖面）。
- `npx eslint desktop tests` 与 `npx vitest run tests/desktop-scene.test.js` 通过。

## 文件归属（Phase 1 起）

| 负责 | 文件 |
| --- | --- |
| 主代理（核心） | `src/` 下其余全部文件 |
| 水草资产 | `scripts/plants/**`，产物 `public/assets/models/plant_*` |
| 石材与器物 | `scripts/stones/**`，产物 `stone_* prop_*` 与 `textures/{metal_*,wood_*,lacquer_*}` |
| 验收工具 | `tools/**` `src/debug.js` `src/calib.js` `scripts/audit-assets.py` |
| 珊瑚资产 | `scripts/corals/**`，产物 `public/assets/models/coral_*` |
| 沉木 / 苔藓资产 | `scripts/wood/**`，产物 `public/assets/models/{wood_*,moss_*}` |
| 鱼 | `src/fish.js` `src/fish/**` `tests/desktop-fish*.test.js` `tests/fixtures/fish-world.js` |
