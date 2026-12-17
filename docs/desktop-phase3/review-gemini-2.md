# Phase 3 审查 · 第二组 · Gemini 4 Neon（2026-12-16，原文）

### 一、明确结论

#### 1. 四缸签收结论（均无视觉 P0，全部「有条件签收」）

| 缸 | 结论 | 放行理由与前置条件 |
|---|---|---|
| **ADA 岩组 `iwagumi`** | **有条件签收** | 12 个机位 100% 像素核查 **P0 = 0**，青龙石、3D 底床与无框超白缸观感自然，4K 性能全机位达标（中位 `5.15–9.80 ms`，P95 `≤ 10.6 ms`）。<br>**条件**：① 补跑 `T2.2`（有化妆砂却未测）；② 修复公共底座的编辑器缺陷（`editor.js` `spin` 撤销栈串扰、`reachOf` 坡面更新、编辑后鱼群底床 `heightMap` 未重算）。 |
| **苔石山 `donha`** | **有条件签收** | 9 个机位与 10 秒 1080p60 环绕视频 `donha.mp4` 观感出色、**P0 = 0**，运动补偿闪烁跳变仅 `0.011%` / P99 `8`。<br>**条件**：① 4K 关垂直同步 `cam_valley`（P95 `18.2 ms`）与 `cam_substrate_cut`（P95 `17.6 ms`）触碰 3.4 节 `≤ 16.6 ms` 门槛，须补交原始 `perf.json`（含逐帧序列、CPU 提交与频率日志）并压降重机位负载以留出 RTX 4070 档余量；② `T5.3`（`1.264/255`）虽 `leak = 0`，须归档冻结光柱/20 时刻消融的原始结果；③ 补跑 `T2.2`。 |
| **悠然 `yururi`** | **有条件签收** | 构图与水草群落层次极佳、**P0 = 0**，背光屏过渡均匀无死白。<br>**条件**：① `cam_wood_root` P95 踩线 `16.6 ms`（重测越线），同须补原始 `perf.json` 并压降；② `T1.3①` 因全泥无化妆砂实质未测成，须支持全底床反照率对照并补测；③ 修补左侧玻璃反射带明显暗土沟（`cam_left_water.jpg`）与 `cam_underwater_up.jpg` 右上黑边描线；④ 补跑 `T2.2`（至少 `soil` / `full`）。 |
| **灰色山脉 `ashy`** | **有条件签收** | 四缸中视觉完成度最高（**A2 = 0，P0 = 0**），4K 性能全机位充裕（中位 `7.10–9.00 ms`，P95 `≤ 10.1 ms`）。<br>**条件**：① 补跑 `T2.2`；② 修 `cam_waterline.jpg` 露水枝暗轮廓晕与 `cam_underwater_up.jpg` 右上黑边；③ 随公共底座一并修复编辑器与编辑后鱼群底床碰撞未更新。 |

#### 2. 工具与数据是否可信

**结论：总体诚实可信（未发现数据造假、未放宽阈值，抽查报告数字与原始 JSON 100% 吻合），但存在 1 处明确归因错误、若干原始证据被裁剪缺失，以及 2 处工具覆盖/边界缺陷。**

- **数据一致性核对**：[README.md](../../docs/desktop-phase3/README.md) 中全部 9 缸 86 机位性能汇总、36 段 `T6.2` 闪烁表格、9 缸条款通过矩阵及两轮 16,800 帧垂直同步结果，与 [perf-4k.json](../../docs/desktop-phase3/verify/perf-4k.json)、[flicker.json](../../docs/desktop-phase3/verify/flicker.json)、[clauses.json](../../docs/desktop-phase3/verify/clauses.json)、[vsync-4k-1.json](../../docs/desktop-phase3/verify/vsync-4k-1.json)、[vsync-4k-2.json](../../docs/desktop-phase3/verify/vsync-4k-2.json) 逐项核对 **完全一致**。
- **发现的不实归因与证据缺口**：
  1. **T1.2 归因错误**：[README.md](../../docs/desktop-phase3/README.md#L71) 称 `pond`（锦鲤石庭）和 `garden`（江南园林）“柜子与缸同宽，没有外露台面”。核查源码证实**该说法不成立**：[zen.js](../../desktop/src/shells/zen.js#L101) 台面宽 `HW*2+0.22`、深 `HD*2+0.20`，[ming.js](../../desktop/src/shells/ming.js#L63) 台面宽 `HW*2+0.35`、深 `HD*2+0.31`，均比 `classic`（`over=0.08`）更宽；实因台面 `J.flush()`（[zen.js](../../desktop/src/shells/zen.js#L105)、[ming.js](../../desktop/src/shells/ming.js#L65)）漏传 `y0` 导致 `o.position.y === 0`，被 [debug.js](../../desktop/src/debug.js#L80) 的 `o.position.y < 0` 漏标为 `'室内'`，并非无台面。
  2. **原始证据被摘要化裁剪**：[perf-4k.json](../../docs/desktop-phase3/verify/perf-4k.json) 仅留 `[中位, P95]`，删掉了 `perf.py` 生成的逐帧 `ms` 数组、`cpuSubmit` 与 `clocks()` 频率日志，使报告里“10、17、2 三帧一循环”“CPU 提交 ≤ 3.4 ms”“无降频”无法独立复核；`vein.py` 的 `leaf-base` / `leaf-markers` 诊断图、`donha` T5.3 冻结光柱消融数据、`planted` T6.2 固定段热图亦未归档。

---

### 二、A1–A7 计分表（四缸 × 7 项，100% 原始像素核查）

> 口径同规格书 3.3 节：`0` = 无可察觉程序化破绽，`1` = 100% 极近景轻微人工规律（中景不出戏），`2` = P0 一票否决。四缸 **P0（2 分项）均为 0**。

| 编号 | 检查项 | `iwagumi` | `donha` | `yururi` | `ashy` | 扣分图名、像素坐标与 100% 裁剪核查证据 |
|---|---|---:|---:|---:|---:|---|
| **A1** | 平铺重复感 | **0** | **0** | **0** | **0** | 四缸正射 `sand.jpg`、硬景、3D 底床颗粒、白蜡木柜与灰泥墙均无肉眼周期单元。 |
| **A2** | 规则几何原语感 | **1** | **1** | **1** | **0** | **`iwagumi`**：[cam_plant_macro.jpg](../../docs/desktop-phase3/iwagumi/cam_plant_macro.jpg) `x 160–1160, y 720–1420` 矮珍珠 `carpet` 叶片为薄平椭圆片配笔直细茎（非主体，≤1）。<br>**`donha`**：[cam_plant_macro.jpg](../../docs/desktop-phase3/donha/cam_plant_macro.jpg) `x 800–1600, y 880–1420` 矮珍珠与 `x 970–1280, y 980–1200` 珍珠草呈薄片/直茎。<br>**`yururi`**：[cam_plant_macro.jpg](../../docs/desktop-phase3/yururi/cam_plant_macro.jpg) `x 600–1300, y 560–940` 茎草薄平对生片，且 `x 800–1350, y 320–480` 与 [cam_waterline.jpg](../../docs/desktop-phase3/yururi/cam_waterline.jpg) `x 1060–1300, y 1080–1210` 沉木苔藓单簇偏大、呈明显交叉蕨叶薄片。<br>**`ashy`**：无 `carpet` 与小叶茎草，阔叶/缎带草/板岩/灰白沉木均为 0。 |
| **A3** | 公式纹理感 | **0** | **0** | **0** | **0** | 四缸扫描石材、沉木、苔毯、木柜与叶片均无正弦条纹、规则白筋或雪花噪点。 |
| **A4** | 硬穿插 / 摆拍感 | **1** | **1** | **1** | **1** | **`iwagumi`**：① [cam_shell_pipe.jpg](../../docs/desktop-phase3/iwagumi/cam_shell_pipe.jpg) `x 1254–1296, y 495–525` 与 [cam_shell_corner.jpg](../../docs/desktop-phase3/iwagumi/cam_shell_corner.jpg) `x 1835–1880, y 620–670` 水上玻璃管下探至 `WY-0.06` 造成水面处双截错位断口；② [cam_hero.jpg](../../docs/desktop-phase3/iwagumi/cam_hero.jpg) `x 2388–2500, y 860–1180` 右侧玻璃反射细暗土缝。<br>**`donha`**：① [cam_wood_root.jpg](../../docs/desktop-phase3/donha/cam_wood_root.jpg) `x 1220–1265, y 55–105` 峰顶棱线极少量苔簇外悬；② [cam_substrate_cut.jpg](../../docs/desktop-phase3/donha/cam_substrate_cut.jpg) `x 1480–1550, y 460–540` 坡面偶见孤立大泥粒与少量露土。<br>**`yururi`**：① [cam_left_water.jpg](../../docs/desktop-phase3/yururi/cam_left_water.jpg) `x 140–360, y 1050–1280` 与 [cam_hero.jpg](../../docs/desktop-phase3/yururi/cam_hero.jpg) `x 110–240, y 1000–1140` 左侧玻璃镜像处有明显笔直暗土沟；② [cam_waterline.jpg](../../docs/desktop-phase3/yururi/cam_waterline.jpg) `x 755–795, y 610–670` 露水枝梢直穿平坦水线且水上下折射视觉脱节。<br>**`ashy`**：① [cam_plant_macro.jpg](../../docs/desktop-phase3/ashy/cam_plant_macro.jpg) `x 150–445, y 620–1440` 与 [cam_wood_root.jpg](../../docs/desktop-phase3/ashy/cam_wood_root.jpg) `x 2280–2500, y 750–1350` 左右侧玻璃全反射在泥粒上拉出笔直对称“拉链缝”；② [cam_waterline.jpg](../../docs/desktop-phase3/ashy/cam_waterline.jpg) `x 2110–2550, y 660–740` 露水枝缺毛细爬升；③ [cam_wood_root.jpg](../../docs/desktop-phase3/ashy/cam_wood_root.jpg) `x 1420–1630, y 750–850` 与 `x 1720–1910, y 520–620` 根梢与板岩面有小缝。 |
| **A5** | 塑料 / 无源发光感 | **0** | **0** | **0** | **0** | 四缸零假自发光、AgX 色彩克制自然、无死白爆色或塑料均质反光。 |
| **A6** | 周期性动态感 | **不可终判** | **0** *(不含水面)* | **不可终判** | **不可终判** | **`donha`**：核查 [donha.mp4](../../docs/desktop-phase3/video/donha.mp4)（1920×1080@60fps，600 帧，10 s 绕 `cam_valley` 水平环绕）：DIS 运动补偿 58 组三帧二阶差分跳变仅 **`0.011%`**、P99 = **`8`**（最差单组 `0.023% / 9`，有效像素 `96.3%–98.1%`），热图证实前景 3D 泥砂、苔石山体与碎石全程零高频闪烁，鱼游流畅、前景过镜虚化自然。**但该视频全程未入画水面**，水波连续动态无法凭此终判。其余三缸无视频。 |
| **A7** | 空间割裂感 | **1** | **1** | **1** | **1** | 其余常规机位均为 0，瑕疵集中在 `cam_underwater_up`（及 `ashy` 水线）：<br>**`iwagumi`**：[cam_underwater_up.jpg](../../docs/desktop-phase3/iwagumi/cam_underwater_up.jpg) `x 1020–1140, y 680–950` 水下进水管抖动粗糙且背后水面反射呈硬矩形截断；`x 0–520` 左墙空平、`x 1300–2560, y 0–600` 顶面右半偏平灰。<br>**`donha`**：[cam_underwater_up.jpg](../../docs/desktop-phase3/donha/cam_underwater_up.jpg) `x 0–500` 左墙空平、`x 1300–2560, y 0–600` 顶面右半偏平灰。<br>**`yururi`**：[cam_underwater_up.jpg](../../docs/desktop-phase3/yururi/cam_underwater_up.jpg) `x 2380–2560, y 0–430` 波形反射边沿出现明显**黑边描线 + 淡青纯色块**，`x 1900–2560` 右墙空平。<br>**`ashy`**：① [cam_underwater_up.jpg](../../docs/desktop-phase3/ashy/cam_underwater_up.jpg) `x 2480–2560, y 0–160` 同现右上波形黑边描线；② [cam_waterline.jpg](../../docs/desktop-phase3/ashy/cam_waterline.jpg) `x 2000–2320, y 680–1100` 露水细枝边缘出现 1–2 px 暗色轮廓晕。 |
| **静态六项合计** | （不含 A6） | **3** | **3** | **3** | **2** | 全部满足 **P0 = 0**，且总分远低于旧版基线（12 → 2–3，下降 75%–83%）。 |

---

### 三、第二部分专项审查（工具、未过条款、编辑器、管线与鱼群改动）

#### 1. 工具改动核查（`desktop/tools/`）

- **[bounce.py](../../desktop/tools/bounce.py)**：**合理适配，未放水**。L21/L28 仅跳过场景中根本不存在的材质类型（有却拍不到仍填 `0` 判挂）。但存在两点不足：① `check()` 未测动态 `need < 3` 边界；② `judge()`（L7）对 `a - b` 无最小降幅阈值，导致 `donha` 水草仅降 `0.34%`（`0.7314→0.7289`）也过，而全泥无砂缸（`yururi`）因 `__dt.sand()` 只调 `F.sandTint` 完全测不出来。
- **[caustic.py](../../desktop/tools/caustic.py)**：**合理适配，未放水**。只判场景存在的主木/主石，阈值（`< 1/255` 且 `leak == 0`）未松，4 个反例够用。**发现代码漏洞**：L26–27 用 `.sort((a,b)=>b.def.s-a.def.s)` 找最大件，但 `ashy` 主木/抓石与 `reef` 珊瑚的 `def.s` 是 **3 元数组**（如 `[7.0, 6.4, 8.2]`），数组相减得 `NaN`，排序实际失效（`ashy` 仅因主件恰排首位碰巧选中）。
- **[emission.py](../../desktop/tools/emission.py)**：**物理上合理，未放水**。ADA 背光屏（`backdrop.kind==='screen'`）在真实水景中确为灯板，且 [backdrop.js](../../desktop/src/shells/backdrop.js#L13) 乘了 `F.lamp`，全 9 缸灭灯残光实测严格 `0.0`。不足：`check()` 未覆盖 `sources` 白名单过滤反例；[debug.js](../../desktop/src/debug.js#L22) 用硬编码魔法数 `Math.abs(o.position.z+0.865)<0.002` 识别缸外背光条，耦合了 `HZ`。
- **[tiling.py](../../desktop/tools/tiling.py)**：**规则未放水，但横向覆盖不全**。按场景给 `SAND` 取样框合理，10 个频谱/平铺反例扎实。但 `SAND` 仅配置了 `classic`/`planted`/`reef` 三缸，导致同样有化妆砂的 `iwagumi`/`donha`/`ashy`/`pond`/`garden`（以及纯泥 `yururi`）全部跳过未测。
- **[vein.py](../../desktop/tools/vein.py)**：**阈值未放水（`classic` 实测 `ratio = 0.4815 ≤ 0.82`），但不可独立核验且覆盖面窄**。交付目录未附 `leaf-base` 与 `leaf-markers` 诊断图，无法核实 5 个新描点 `TRACE` 是否确实落在主脉而非暗斑；且 L30 写死只测 `classic`。

#### 2. 报告「未过」条款逐条裁决

| 条款与缸 | 实施方解释是否成立 | 审查裁决（是否必须修） |
|---|---|---|
| **T1.2**（ADA 四缸） | **成立**（`ada.js` `over=0.010` 几乎无外露台面；墙/影调光比精确 `1 : 0.500 : 0.250 : 1`、`causticDelta.wall > 0`、`gap ≈ 0`） | **可豁免**（或工具改测地板/墙面） |
| **T1.2**（`pond` / `garden`） | **不成立**（两缸均有比 `classic` 更宽的台面，失败是 `zen.js:105` / `ming.js:65` `J.flush()` 漏传 `y0` 被 `debug.js:80` 漏标） | **必须修（P1）**：补传 `y0` 后重跑两缸 T1.2 |
| **T5.1**（ADA 四缸） | **成立**（法线 `normal` 全过 `0.663 < 0.75`，反射峰 `0.927` 来自 `panels.js:3` 三盏等距吊灯倒影） | **不改水波**；建议工具做单灯反射隔离 |
| **T1.3①**（`yururi`） | **事实成立但属未验证**（全泥无化妆砂导致 `sandTint` 无效，辐照度三次恒等） | **建议补测（P1）**：支持调暗全底床反照率复核悠然 GI 反弹 |
| **T5.3**（`donha`） | **基本成立但证据未归档**（`clauses.json` 证实 4 区直射 `leak` 严格 `0.0`，唯 `cam_wood_root/p1` 均值差 `1.264/255`、单帧方差大；但报告所称冻结光柱 `-0.02` 与 20 时刻 `0.48` 无原始记录） | **须补存消融原始数据（P1）**，无需大改渲染 |
| **T6.1**（`garden`） | **成立**（`cam_foot` 只拍柜脚 `subject = 0`，其余 11 机位全过且 `black = 0`） | **可豁免**（机位边界） |
| **T6.1**（`reef`） | **不成立（不应免修）**（`cam_coral_blue` 存在 `3949` 死黑像素 / `307` 个 `2×2` 死黑块，属规格书明确要求的蓝光横向复核机位） | **建议修（P1）**：微抬蓝光间接光/暗部保底消除死黑块 |
| **T6.2**（4 段固定机位） | **`classic`/`reef` 各 1 段成立**（`oblique_45-fixed-60` 仅差 1 灰阶且 180 帧打平）；**`planted` `cam_wood_root` 60/180 两段持续未过**（`27 vs 25`，虽补偿后 `16/15` 优于旧版 `18`，但缺差异热图佐证零静景闪烁） | `classic`/`reef` 豁免；**`planted` 补差异热图核实（P1）** |
| **4K P95**（3 机位） | **机理解释合理但原始证据缺失且 4070 余量堪忧**（`gpu P95 ≤ 10.4 ms`、`throughput3 P95 ≤ 11.4 ms`、vsync 16800 帧无 >25 ms；但 `perf-4k.json` 删掉了原始帧序列与频率日志，且 `donha` 在 5070 Ti 上 `cam_oblique_45` 中位已 `10.6 ms`、`vsync-4k-2.json` `cam_substrate_cut` 最大帧已摸到 `25.0 ms`） | **必须补原始 `perf.json` 并优化 `donha` 负载/提交（P1）**，且须在 RTX 4070 档实测 |

#### 3. 编辑器核查（`editor.js` / `world.js` / `editor.json` / 实机图）

发现 **4 个真实代码缺陷** 与 **2 处验证盲区**：
1. **`spin` 定时器不随选中物件/撤销重置，导致撤销栈失真**（[editor.js](../../desktop/src/editor.js#L71-L74)）：`wheel` 用 `first = !spin` 决定 `record`，但 `down`/`undo`/`stop` 均不清理 `spin` 且不记录归属 `id`。在 260 ms 内切选另一物件 B 并滚轮旋转/缩放，B 的修改以 `record: false` 执行，既不进 `world.undo` 也不加 `steps`，按 `Ctrl+Z` 或「放弃」均无法还原 B；旋转后 260 ms 内按 `Ctrl+Z` 再滚轮也会漏记撤销。
2. **编辑挪石后鱼群底床高度图与坡度场未更新**（[world.js](../../desktop/src/world.js#L7)、[fish/world.js](../../desktop/src/fish/world.js#L143-L144) & [L164-L167](../../desktop/src/fish/world.js#L164-L167)）：`createWorld` 仅在启动时预采样一次静态 `heightMap(ground)` 并 `setGround(floor)`；编辑挪动石头后 `bed.refresh()` 会重算石脚堆沙（高度变化可达 ~1.8 cm），但 `fish.rebuildSolids` 只更新硬景 SDF，**不重算 `floor`/`rise`**，导致编辑后鱼群会穿入新堆沙或悬空绕开旧堆沙。
3. **`reachOf` 缸口高度裁切在拖向低坡或跨缸沿斜枝时可漏检穿玻璃**（[editor.js](../../desktop/src/editor.js#L22-L29) & [L63](../../desktop/src/editor.js#L63)）：① `drag.reach` 只在 `pointerdown` 算一次，把含露水枝的沉木从高坡拖向低谷时，原本 `y > TH` 被跳过的顶点会随 `dy < 0` 落入 `y ≤ TH` 的玻璃区间却不受限位；② 只检顶点不检跨 `y = TH` 的三角边，斜穿侧玻璃的枝段会漏检；③ 拖动过程中未屏蔽 `wheel` 事件，边拖边滚轮会使 `drag.reach` 过时。
4. **重计算重复触发与无变动入栈**（[editor.js](../../desktop/src/editor.js#L52-L56), [L72](../../desktop/src/editor.js#L72)；[world.js](../../desktop/src/world.js#L8-L9)）：① 按钮 `turn()`/`scale()` 顶到玻璃触发回退时，`run` 同步连续调用两次 `world.edit(..., { live:false })`，重复执行两遍 `bed.refresh` + `voxelize` + `gi.revoxel` + `fish.rebuildSolids`；② `wheel` 260 ms 定时器晚于 `world.js` 250 ms `commit`，每次停滚都把整套重计算连跑两遍；③ 缩放到上下限（0.5× / 1.8×）后继续点击放大/缩小仍压入空撤销步；④ `stop(true)` 保存后 `world.js` 的 `undo` 数组从不清空（长会话累积快照内存）；⑤ 若将来有场景省略 `rot`，`reset()` 用 `Object.assign` 不会删除新增的 `rot` 键（`world.undo()` 里做了删键，`reset()` 漏做）。
5. **实机验证盲区**：[editor.json](../../docs/desktop-phase3/editor/editor.json#L80-L113) 是在撤销回原位 `x = -1.74` 后才测旋转和缩放（`x` 全程未变），**实际未触发过 L54–56 的贴壁旋缩限位分支**；拖动帧间隔 P95 达 `50.06 ms`；控制台还记录了 1 条 404 报错（L147）。另外 [4-松手.jpg](../../docs/desktop-phase3/editor/4-松手.jpg) 与 [7-重载后.jpg](../../docs/desktop-phase3/editor/7-重载后.jpg) 对比可见拖动松手后水草穿石、重载后才让位（报告已知缺口已声明）。

#### 4. `pipeline.js` 不清屏与 `fish/body.js` + `fish/world.js` 坡度修正副作用核查

- **[pipeline.js](../../desktop/src/pipeline.js#L96-L97) `full()` 改 `renderer.autoClear = false`**：
  - **渲染正确性无已知副作用**：核查 [pipeline.js](../../desktop/src/pipeline.js#L16-L85)、[dof.js](../../desktop/src/dof.js#L15-L62)、[passes.wgsl.js](../../desktop/src/passes.wgsl.js) 与 [batch.js](../../desktop/src/batch.js#L36-L40)，所有经 `full()` 调度的全屏通道均用 `QuadMesh` + `NoBlending` + 关闭深度测试且零 `discard`（`batch.js` 的 scissor 仅绑定在对应 G-buffer pass），100% 像素完全覆写；WebGPU 规范没有 `loadOp: 'discard'`，借 `autoClear = false` 避开部分显卡非 1024 对齐尺寸下的快速清屏花块是合理做法。
  - **轻微副作用（P2）**：① WebGPU `loadOp` 由 `'clear'` 变为 `'load'`，每个全屏通道增加一次旧显存读带宽（当前 4K 性能已在此改动后测得，独显影响很小，但在带宽受限显卡上会略增耗时）；② 无 `try/finally`，若某个 pass 抛异常会遗留 `autoClear = false` 至下一帧开头。
- **[fish/body.js](../../desktop/src/fish/body.js#L57), [L75](../../desktop/src/fish/body.js#L75) 与 [fish/world.js](../../desktop/src/fish/world.js#L144) 坡度修正**：
  - **数学公式正确**：平面斜坡上球体不入坡的条件确为 $y /ge /text{ground}(x,z) + R / /cos/theta$，$/text{rise} = /sqrt{1+g_x^2+g_z^2} = 1//cos/theta$，`clearance` 与 `resolve` 口径一致。
  - **三个轻微边界副作用（P2）**：① **凹谷/陡坎仍可能轻擦**：`rise` 在球心用 `2e = 0.025`（6.5 mm）差分，而锦鲤/金鱼球半径 `R` 远大于 `e`，当球心在平底谷底而球边紧贴陡坡脚时，中心 `rise ≈ 1` 仍无法感知 `R` 之外突然抬升的坡面；② **窄缝纯竖直推挤**：九缸 `maxRise` 实测达 `1.43–2.33`（`iwagumi` 最高 `2.329`），`resolve` 仅沿 `+y` 竖直抬高 `p.y += h` 而不沿坡面法线斜推、也不置 `push.hit` 抵消向下的速度分量，在陡坡与低矮石底狭缝间会更易触发 `back()` 退帧；③ **贴壁边界差分衰减**：[fish/world.js](../../desktop/src/fish/world.js#L174) 的 `heightMap` 在距离玻璃 `< 0.0125` 处钳位，会使中心差分坡度低估最多一半（一般有 `GRAIN = 0.010` 余量兜底）。

---

### 四、问题清单（按 P0 / P1 / P2 排序）

> **P0 数量：0**（四缸无第一眼出戏的视觉破绽，无数据造假；P95 超线三机位在开垂直同步实测无掉帧且 GPU/三帧在途均 < 11.4 ms，但因原始帧序列缺失与 4070 档余量风险列为高优先 P1 / 有条件签收阻塞项）。

| 级别 | 位置（图名坐标 / 文件行号） | 现象 | 建议改法 |
|---|---|---|---|
| **P1** | [zen.js:105](../../desktop/src/shells/zen.js#L105)、[ming.js:65](../../desktop/src/shells/ming.js#L65)、[README.md:71](../../docs/desktop-phase3/README.md#L71) | `pond`/`garden` 实际有宽大外露台面，但台面 `J.flush()` 漏传 `y0`，导致 [debug.js:80](../../desktop/src/debug.js#L80) 漏标 `'table'`、`T1.2` 失败，报告归因错误。 | 给台面 `J.flush({ y0:-0.05 })`（或直接给台面挂 `userData.label='table'`），重跑两缸 `T1.2` 并更正报告说明。 |
| **P1** | [perf-4k.json](../../docs/desktop-phase3/verify/perf-4k.json)（`donha/cam_valley` P95 `18.2 ms`、`cam_substrate_cut` `17.6 ms`、`yururi/cam_wood_root` `16.6 ms`） | 3 机位触碰 3.4 节 `≤ 16.6 ms` 门槛；`perf-4k.json` 删掉了逐帧序列、CPU 提交与频率日志无法独立核实；`donha` 在 5070 Ti 上余量已偏薄（中位最高 `10.6 ms`，vsync 最大 `25.0 ms`）。 | 归档 `perf.py` 原始输出；排查关垂直同步下的提交扎堆并优化 `donha` 过绘制/颗粒数；补充 RTX 4070 档实测。 |
| **P1** | [editor.js:71-74](../../desktop/src/editor.js#L71-L74) | `wheel` 的 `spin` 定时器不绑定选中对象且 `down`/`undo`/`stop` 不清理，260 ms 内切选另一物件或撤销后再滚轮会以 `record:false` 修改物件，破坏撤销栈与「放弃」还原。 | 在 `down`/`undo`/`stop` 以及 `sel` 变更时清理 `spin`（并提交挂起状态），`spin` 记录所属 `sel` 与操作类型；同时在拖动中禁用 `wheel`。 |
| **P1** | [world.js:7](../../desktop/src/world.js#L7)、[fish/world.js:143-144](../../desktop/src/fish/world.js#L143-L144) & [L164-167](../../desktop/src/fish/world.js#L164-L167) | 编辑挪石后 `bed.refresh()` 改变石脚堆沙高度，但 `fish.rebuildSolids` 未重建预采样的 `heightMap` 与 `setGround`，导致鱼群碰撞与新底床错位。 | 在 `fish/world.js` 的 `rebuild` 中同步重建 `floor = heightMap(ground, b.glassInner)` 并调用 `setGround(floor)`。 |
| **P1** | [editor.js:22-29](../../desktop/src/editor.js#L22-L29), [L63](../../desktop/src/editor.js#L63) | `reachOf` 仅在按下时算一次且只按 `y ≤ TH` 过滤顶点，带露水枝沉木从高坡拖向低谷或斜枝跨缸沿时仍可能穿出侧玻璃；`editor.json` 亦未实测贴壁旋缩分支。 | 拖动 `flush` 时或按目标高度差 `dy` 重估 `top - dy`（并对跨 `y=top` 的三角边求交点）；补充贴壁旋转/放大及跨对象撤销自动化用例。 |
| **P1** | [tiling.py:40](../../desktop/tools/tiling.py#L40)、[vein.py:7,30](../../desktop/tools/vein.py#L7)、[bounce.py:34](../../desktop/tools/bounce.py#L34)、[caustic.py:26-27](../../desktop/tools/caustic.py#L26-L27) | ① `tiling.py` 漏测其余 6 缸；② `vein.py` 未附 `leaf-base/leaf-markers` 诊断图；③ `yururi` 全泥无砂导致 `bounce.py` 测不了 GI 反弹；④ `caustic.py` 用 `b.def.s - a.def.s` 排序遇到数组 `s` 得 `NaN`；⑤ `donha` T5.3 消融与 `planted` T6.2 固定段缺原始图/数据。 | 补全 9 缸 `tiling.py`；归档 `vein.py` 诊断图、`donha` T5.3 消融、`planted` 固定段热图；`debug.js` 支持全底床调暗补测 `yururi` T1.3①；`caustic.py` 对数组 `s` 取 `Math.max(...s)`。 |
| **P1** | [clauses.json](../../docs/desktop-phase3/verify/clauses.json)（`reef` `cam_coral_blue` T6.1） | 珊瑚礁夜间蓝光机位存在 `3949` 像素（0.25%）和 `307` 个 `2×2` 死黑块。 | 微抬夜间蓝光下环境/间接光底或 `veil` 下限，消除拱洞死黑块并重测。 |
| **P1** | [yururi/cam_left_water.jpg](../../docs/desktop-phase3/yururi/cam_left_water.jpg) `x 140–360, y 1050–1280`；[ashy/cam_plant_macro.jpg](../../docs/desktop-phase3/ashy/cam_plant_macro.jpg) `x 150–445, y 620–1440` | `yururi` 左侧玻璃镜像处出现明显笔直暗土沟；`ashy` 左右侧玻璃全反射在泥粒上拉出笔直对称“拉链缝”。 | 延续草毯/低矮前景草至侧玻璃内壁（`yururi` 补 `carpet` 贴边），微调贴壁颗粒随机高度扰动打破严格对称暗缝。 |
| **P1** | [yururi/cam_underwater_up.jpg](../../docs/desktop-phase3/yururi/cam_underwater_up.jpg) `x 2380–2560, y 0–430`；[ashy/cam_underwater_up.jpg](../../docs/desktop-phase3/ashy/cam_underwater_up.jpg) `x 2480–2560, y 0–160`；[iwagumi/cam_underwater_up.jpg](../../docs/desktop-phase3/iwagumi/cam_underwater_up.jpg) `x 1020–1140, y 680–950` | 仰视机位水面折射/反射边界出现明显黑边描线与纯色青块，进水管背后水面反射呈矩形硬截断。 | 检查 `passes.wgsl.js` 水下空路径多次折射/全反射回退边界的权重混合与裁剪范围，消除硬黑描线与矩形断边。 |
| **P1** | [ashy/cam_waterline.jpg](../../docs/desktop-phase3/ashy/cam_waterline.jpg) `x 2000–2320, y 680–1100` | 露水细枝边缘贴亮灰背景出现 1–2 px 暗色描边晕。 | 排查 `dof.js`（九宫格最小深度扩展）或 `passes.wgsl.js` 在水面/背板交界处的前景轮廓混合，消除暗边晕。 |
| **P2** | [ada.js:64](../../desktop/src/shells/ada.js#L64)、[iwagumi/cam_shell_pipe.jpg](../../docs/desktop-phase3/iwagumi/cam_shell_pipe.jpg) `x 1254–1296, y 495–525` | 水上段玻璃管延伸至 `WY-0.06`（入水 1.5 cm），与水下折射段在水面处形成两小截错位叠影。 | 将水上段玻璃管末端精准截在 `WY`（与浸水段 `WY-0.0015` 衔接），避免越过水面产生双管断头。 |
| **P2** | [yururi/cam_waterline.jpg](../../docs/desktop-phase3/yururi/cam_waterline.jpg) `x 1060–1300, y 1080–1210`；`iwagumi`/`donha` `cam_plant_macro.jpg` | `yururi` 沉木苔藓单簇偏大呈交叉蕨叶卡片感；`carpet` / `pearl` / 茎草极近景仍有纸片感；露水枝缺局部毛细液面爬升。 | 缩小 `yururi` 苔藓单簇缩放并加密底层贴地苔；后续迭代替换前景矮珍珠与茎草扫描厚度/微弧资产。 |
| **P2** | [editor.js:52-56,72,82,86](../../desktop/src/editor.js#L52-L56)、[world.js:8-9](../../desktop/src/world.js#L8-L9)、[editor.json:147](../../docs/desktop-phase3/editor/editor.json#L147) | 按钮贴壁旋缩与滚轮停手（250 ms vs 260 ms）均会触发两遍 `heavy()` 重建；满缩放仍记空撤销步；`stop(true)` 不清 `world.undo`；`reset()` 未清理额外键；页面有 1 条 404 报错。 | 合并贴壁修正后再单次提交；统一停手提交定时器；无变化跳过入栈；保存清空撤销栈并修复 404 资源。 |
| **P2** | [pipeline.js:97](../../desktop/src/pipeline.js#L97)、[fish/body.js:75](../../desktop/src/fish/body.js#L75)、[fish/world.js:144](../../desktop/src/fish/world.js#L144) | `full()` 无 `try/finally` 保护 `autoClear`；坡度修正仅在球心采样 `2e` 差分且纯竖直推挤，陡坎凹谷与贴壁边界存在理论误差。 | `full()` 加 `try/finally`；如未来出现陡坎轻擦，可改为按半径 `R` 周围多点最大高程或沿坡法线推挤。 |

---

### 五、本次审查判断不了的项目（须补证据或实测）

1. **`iwagumi`、`yururi`、`ashy` 三缸的动态稳定性与 A6**：三缸均无实录视频，也未跑 `flicker.json`（只测了 `classic`/`planted`/`reef`）。
2. **`donha` 的连续水面波纹动态（T5.1 / A6 水面部分）**：[donha.mp4](../../docs/desktop-phase3/video/donha.mp4) 全程拍的是 `cam_valley` 谷口中低景，**未拍到水面**，无法肉眼核实 180 帧水面波纹流畅度与无周期跳回。
3. **4K 性能报告中三项关键声明**：因 [perf-4k.json](../../docs/desktop-phase3/verify/perf-4k.json) 删掉了原始逐帧数组与环境遥测，无法独立验证“10、17、2 三帧一循环”、CPU 提交 `≤ 3.4 ms`、GPU/CPU 全程无降频，以及 **RTX 4070 档显卡**的实际帧率表现。
4. **`vein.py` 新描点是否准确落在主脉上**：未附 `leaf-base` 与 `leaf-markers` 诊断图，无法视觉复核 5 个新坐标点。
5. **`donha` T5.3 冻结光柱（`-0.02`）与 20 时刻均值（`0.48`）消融结果**：仅写在文字报告里，未存进 [clauses.json](../../docs/desktop-phase3/verify/clauses.json) 或独立 JSON。
6. **其余 6 缸（含本组四缸）的 T2.2 频谱量化结果**与 **`yururi` 的 T1.3① GI 反弹量化结果**：目前未测或测法失效。
7. **规格书 3.2/3.4/5 节另几项全系未交项**：T4.1 跨水线物件实时拖动/旋转/缩放后的动态湿痕精度（`≤ 2 mm`）、编辑器贴壁旋转/缩放实机验证、IAPLC/ADA 实拍并排对照、多缸切换加载卡顿实测、以及默认开启沙箱下的桌面壳真实启动验证。
