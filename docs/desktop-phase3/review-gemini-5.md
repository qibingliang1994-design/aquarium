# Phase 3 第三轮复审（终审签收）· Gemini 4 Neon（2026-12-17）

> 依据：[docs/desktop-tank-realism-spec.md](../desktop-tank-realism-spec.md)（第 3 节与 3.3 节 A1–A7） · 上轮基线：[review-gemini-3.md](review-gemini-3.md)、[review-gemini-4.md](review-gemini-4.md)。
> 审查范围：本轮 4 项改动对应的源码、九缸重拍 2560×1440 定稿图（含总览与 100% 原始像素局部裁剪核查）、[lythwood_room.hdr](../../desktop/public/assets/hdris/lythwood_room.hdr) 原始数值校准，以及 `.tmp/check/cache.json` 指向的全部最新原始检查 JSON（不含正在另测的垂直同步帧间隔）。

---

## 一、明确签收结论

1. **江南园林 `garden`：解除有条件限制，正式「无条件签收」。**
   - 上轮两项放行条件（消除前景铁皇冠穿石、修正 T6.1 主体归类并消除柜门黑缝）均已在源码、100% 原始像素图与最新自动化数据中彻底闭合，9 项适用条款全绿，`P0 = 0`、`P1 = 0`。
2. **全系九缸：全部维持正式「签收」。**
   - 换用住家客厅 HDRI 与重做矮珍珠/珍珠草后，九缸整体写实度较上轮**净提升**（摄影棚栏杆反光彻底消失、矮珍珠草毯去纸片感效果显著、胡桃木与红木柜体质感更自然）；无新增 P0 或阻塞签收的 P1，仅检出若干 **P2** 瑕疵与工程同步项（见第四节）。

---

## 二、四项改动逐条审查结论

### 改动 1：江南园林两个放行条件 —— **通过**

- **条件① 挪开前景灰石，消除铁皇冠穿石**：
  - **代码与像素依据**：[garden.js:31](../../desktop/src/scenes/garden.js#L31) 将 `m4`（`stone_moss_3`）移至 `x: -0.80, z: 0.45`。100% 裁剪核查 [garden/cam_plant_macro.jpg](garden/cam_plant_macro.jpg)（`x 550–1450, y 720–1380`）与 [garden/cam_wood_root.jpg](garden/cam_wood_root.jpg)：原 `x 985–1100, y 950–1000` 叶片从前景灰石正中穿透的硬穿模已**彻底消除**；当前仅有一片下垂叶尖（`x ~970–1000, y 1030–1080`）轻贴灰石左缘外侧，后方竖叶从水草泥中自然伸出。
  - **连带核查**：同步 100% 放大查看右侧苔石 `m1`（[garden/cam_plant_macro.jpg](garden/cam_plant_macro.jpg) `x 1300–2200, y 500–1180`）及青花罐（[garden/cam_porcelain.jpg](garden/cam_porcelain.jpg)），无新增穿石或穿罐。
- **条件② T6.1 主体纳入台面与柜体 + 柜门缝补裁口**：
  - **工具逻辑核实**：[room.js:20](../../desktop/src/room.js#L20) 为缸壳子对象统一打标 `userData.shell = true`，[kit.js:26](../../desktop/src/shells/kit.js#L26) 为门后/柜内遮光暗盒打标 `material.userData.cavity = true`，[debug.js:139](../../desktop/src/debug.js#L139) 将 `shell && !cavity && b.max.y < 0.12` 标为 `'cabinet'`，[clip.py:35](../../desktop/tools/clip.py#L35) 将 `table` 与 `cabinet` 均保留在 `subject` 内。做法物理合理、未放宽阈值，且让全系底柜首次真正接受死黑校验。
  - **门缝裁口与像素实测**：[ming.js:102](../../desktop/src/shells/ming.js#L102) 在四扇门五道竖缝后补足木质裁口条。100% 放大 [garden/cam_foot.jpg](garden/cam_foot.jpg) 与 [garden/cam_cabinet.jpg](garden/cam_cabinet.jpg) 确认门缝内可见温暖暗红木裁口、不再直通死黑暗腔；实图整帧像素统计 [garden/cam_foot.jpg](garden/cam_foot.jpg) `<=3` 像素由上轮 `1,045`（`281` 个 `2×2` 块）降至 **`0`**，`>=253` 为 `0`。
  - **自动化数据**：最新 `garden/T6.1`（`20261217T054213`）12 机位全部转绿：`cam_foot` `subject = 961,379`、`cam_cabinet` `subject = 1,530,185`、`cam_joint` `subject = 267,546`，全缸 `black = 0, blocks = 0, max_white = 0.00011`。九缸 `T6.1` 亦全部 `passed: true`。

### 改动 2：室内环境光换为住家客厅 HDRI（`lythwood_room`） —— **通过（含 1 项 P2 水下仰视拼接瑕）**

- **色彩校准与墙面/柜体（无偏色、无发灰）**：
  - 独立解码 [lythwood_room.hdr](../../desktop/public/assets/hdris/lythwood_room.hdr)（4096×2048）并按 [room.js:11](../../desktop/src/room.js#L11) 与 [assets.js:60-63](../../desktop/src/assets.js#L60-L63)（`sat: 0.55, gain: [0.830, 1.015, 1.275]`）复算：原片暖偏均值 `[1.172, 0.878, 0.557]` 经校准后为极中性的 **`[0.878, 0.909, 0.917]`**（上半球 `[0.918, 0.941, 0.914]`）。
  - 实测九缸 `cam_hero.jpg` 背墙灰泥区域均值稳定在 `RGB (172–178, 164–171, 153–159)`（`R - B = +18~+19`），呈现干净温润的中性暖灰泥墙，无泛黄、泛绿或发灰。
  - 九缸柜体明暗与发色均扎实耐看：`reef` 白色烤漆柜 `RGB (186, 178, 169)` 干净中性；`planted` 橡木、`classic` 深胡桃、`pond` 暖胡桃、`garden` 红木与 ADA 四缸白蜡木在 [总览.jpg](总览.jpg) 及 [classic/cam_hero.jpg](classic/cam_hero.jpg) 中木纹与暗部层次均未塌陷，[garden/cam_cabinet.jpg](garden/cam_cabinet.jpg) 与 [garden/cam_foot.jpg](garden/cam_foot.jpg) 的漆面漫反射高光较旧摄影棚更柔和自然。
- **前玻璃反光与校准球（明显改善）**：
  - 全部 9 缸场景采用 `room: { k: 0.55, yaw: 0.47 }`，将客厅深色电视柜侧正对缸前。
  - 核查 [garden/calib.jpg](garden/calib.jpg) 镜面球已清晰映出真实住家环境（壁炉、窗帘、木地板与天花）；100% 放大 [reef/cam_wood_root.jpg](reef/cam_wood_root.jpg)（`x 1100–1900, y 100–700`）确认上轮残留的**旧摄影棚栏杆反射虚影已 100% 消失**；九缸前玻璃均无发白或刺眼亮块。
- **水线、亮度与暗部层次（无退步）**：
  - 逐张核查九缸 `cam_waterline.jpg` 与 `cam_oblique_45.jpg`，水面弯月面、掠射倒影与亮度对比均维持良好；[garden/cam_joint.jpg](garden/cam_joint.jpg)（`x 0–420, y 950–1160`）与 [iwagumi/cam_shell_pipe.jpg](iwagumi/cam_shell_pipe.jpg)（`x 0–320, y 420–520`）水面出现克制的窗光反射，符合 T1.1 居家光场特征。
  - 复测 [reef/cam_coral_blue.jpg](reef/cam_coral_blue.jpg) 蓝光拱洞框（`x 100–800, y 560–930`）：Rec.709 中位由上轮 `16.1` 微升至 **`17.1`**，`lum < 2` 为 `0.08%`，`lum < 5` 为 `9.53%`，暗部层次无回退。
- **显性新瑕疵（P2，需如实指出）**：
  - 在九缸全部 **`cam_underwater_up.jpg`** 中（7 缸左视 `x 220–920, y 240–860`；`yururi`/`ashy` 右视 `x 1550–2220, y 160–680`），由于新 HDRI 侧向引入了明亮清晰的白色嵌板衣柜/门框，反衬出 [passes.wgsl.js:176-179](../../desktop/src/passes.wgsl.js#L176-L179) 中水面全内反射经侧玻璃出射命中程序化 `wood_floor`（`kf`）与 `wall`（`kw`）的那一块**深棕色木地板色块**边界极其生硬突兀——画面从下到上呈「清晰白门 → 陡然切出悬浮深棕锯齿块 → 顶段斯涅尔窗又切回白门」的三段硬断层。虽然物理路径可解释且下段白门比旧素墙更具居家线索，但实拍浅色住家 HDRI 与程序化深棕地板以 `sp = 0.02` 硬拼造成的突兀“棕补丁”在水下仰视机位第一眼较扎眼，列为 **P2**。

### 改动 3：矮珍珠草毯与珍珠草重新生成 —— **显著提升，通过（含 1 项 P2 贴壁露土副效应）**

- **几何与微距观感**：
  - 代码核实 [grow.py:60-65,71-97,152-153](../../desktop/scripts/plants/grow.py#L60-L97)：`montecarlo` 升级为 `rows=[0,.3,.68,1], cols=2`，加入叶面横向拱卷 `curl=0.22–0.50`、25% 勺形上翘叶（`cup`）及不规则走茎轮廓 `edge(a)`；`pearl` 升级为 `rows=[0,.45,1], cols=2` 与 `curl=0.26`、`bend=0.7`、`whorl=(3,4)`。
  - 100% 原始像素核查 [planted/cam_plant_macro.jpg](planted/cam_plant_macro.jpg)、[iwagumi/cam_plant_macro.jpg](iwagumi/cam_plant_macro.jpg)、[donha/cam_plant_macro.jpg](donha/cam_plant_macro.jpg)、[yururi/cam_plant_macro.jpg](yururi/cam_plant_macro.jpg)、[classic/cam_plant_macro-dof0.jpg](classic/cam_plant_macro-dof0.jpg) / [dof1](classic/cam_plant_macro-dof1.jpg) 及 [garden/cam_porcelain.jpg](garden/cam_porcelain.jpg)：
    - **矮珍珠**：原先的单面贴纸/纸片感已基本彻底消除。每片小叶均呈现饱满的拱形/微勺状 3D 体积与自然受光明暗渐变，高低叠层有机贴附泥粒，微距实拍感大幅跃升（`iwagumi`、`donha` 矮珍珠观感已从上轮 `A2 = 1` 实质逼近 `0`）。
    - **珍珠草**：茎枝曲折与轮生微卷小叶层次丰富，纸片感明显收敛；仅在 [classic/cam_plant_macro-dof0.jpg](classic/cam_plant_macro-dof0.jpg) 左侧（`x 250–550, y 420–680`）关景深 100% 放大时，个别正对镜头的顶芽边缘略偏柔，在 `dof1` 与中景完全自然。
- **顺带发现的副效应（P2）**：
  1. **侧玻璃镜像线点状露土略加重**：由于新版 `montecarlo` 外缘改为不规则收缩轮廓 `edge(a)`，在 [iwagumi/cam_hero.jpg](iwagumi/cam_hero.jpg)（左缘 `x 50–200, y 870–1100`、右缘 `x 2360–2520, y 860–1150`）与 [donha/cam_hero.jpg](donha/cam_hero.jpg)（右缘 `x 2360–2520, y 890–1140`）沿侧玻璃镜面轴线露出一道较清晰的点状暗泥斜缝（中景不构成硬穿帮，但比上轮更显眼）。
  2. **4K 耗时小幅上浮**：受草毯精细网格影响，`iwagumi` 最慢中位由 `9.60 ms` 升至 `10.60 ms`（`cam_shell_pipe` / `cam_plant_macro`），`donha` 最慢中位由 `10.60 ms` 升至 **`11.30 ms`**（`cam_oblique_45`，距 `12.0 ms` 门槛仅余 `0.70 ms`）。在 RTX 5070 Ti 上九缸仍全过 3.4 门槛，但后续若上 RTX 4070 档需重点盯防。

### 改动 4：锦鲤石庭 `pond` 格栅门后背板提亮一档 —— **通过**

- **代码与像素依据**：[zen.js:70,114](../../desktop/src/shells/zen.js#L70) 门后背板改用胡桃木贴图配 `tint: [0.44, 0.38, 0.33]`，且 [zen.js:124](../../desktop/src/shells/zen.js#L124) 门缝补有木质裁口。
- 100% 放大核查 [pond/cam_cabinet.jpg](pond/cam_cabinet.jpg)（`x 750–1850, y 350–1250`）及 [pond/cam_hero.jpg](pond/cam_hero.jpg)：透过 17 根竖格栅与背后横撑可清晰辨认深胡桃木背板木纹与柔和暗影，既无死黑空洞也未过亮削弱格栅纵深；最新 `pond/T6.1` 中 `cam_cabinet`（`subject = 1,488,565`）仅 `1` 个孤立 `<=3` 像素、`0` 个 `2×2` 死黑块，`passed: true`。

---

## 三、最新 `.tmp/check/cache.json` 条款与 4K 性能复核

逐条核对 `.tmp/check/cache.json` 指向的最新原始 JSON（运行时间 UTC `2026-12-17T05:35–05:54Z`），确认**未过条款集合与上轮裁定完全同批（且 `T6.2` 较上轮少 1 段未过），原豁免依据全部仍然成立**：

| 类别 | 对象 | 最新原始数值 | 核对结论 |
|---|---|---|---|
| **T1.2** | `iwagumi` / `donha` / `yururi` / `ashy` | `table = 0`（ADA 齐平无台面）；`wall`（117,773–118,102 px）与 `shadow`（409–653 px）调光比精确 `1.0 / 0.5 / 0.25 / 1.0`；`causticDelta.wall = 0.00084–0.00123 > 0`；`additive = 0`；`gap = -2.86e-8` | **仍成立，维持豁免** |
| **T5.1** | `iwagumi` / `donha` / `yururi` / `ashy` | `normal` 全过（`maxSpatial = 0.6628 < 0.75`，`maxTemp = 0.9723 < 0.98`）；仅 `highlight` 空间峰 `0.9272–0.9276`（三盏等距吊灯镜面成像） | **仍成立，维持豁免** |
| **T5.3** | `donha` | 4 个背阴区 `leak` 全为 **`0.0`**；`cam_wood_root/p1` `difference255 = 1.194`（较上轮 `1.273` 略降），其余 3 区 `0.024–0.630` | **仍成立，维持豁免** |
| **T5.3** | `ashy` | 8 个区中 7 区 `leak = 0.0`、`difference255 ≤ 0.125`；仅 `cam_hero/wood` `leak = 5.5301189405554396e-08`（fp16 1 ULP 边界），画面差仅 `0.047/255` | **仍成立，维持豁免** |
| **T6.2** | `classic` / `planted` / `reef`（36 段） | **`reef` 12 段全过**（`oblique_45-fixed-60` 降为 `5 vs 5`）。仅 3 段 P99 高 `1/255`：`classic/oblique_45-fixed-60` `7 vs 6`（180 帧 `7 vs 7` 过）、`planted/wood_root-fixed-60` 与 `180` 均 `26 vs 25`（较上轮 `27` 降 1）；跳变率全 `≤ 0.723%`，18 段环绕全大幅优于旧版 | **仍成立，维持豁免** |
| **T6.1** | 全部 9 缸（含 `garden`） | **9 缸全过**（`blocks = 0`，`max_white ≤ 0.00108`）；`garden` 12 机位 `black = 0`（含 `cam_foot`/`cam_cabinet`/`cam_joint`） | **全绿通过** |
| **4K 性能** | 全部 9 缸（86 机位） | **9 缸全过 3.4 门槛**（`gate34: true`）：中位最高 `11.30 ms`（`donha/cam_oblique_45` ≤ 12.0），P95 最高 `16.10 ms`（`yururi/cam_oblique_45` ≤ 16.6，其 3 帧滑动平均 P95 仅 `10.20 ms`）；GPU 频率 `2490–2782 MHz`、显存 `14001 MHz`、CPU `100/100` 无降频 | **全绿通过** |

> 附注：[debug.js:60](../../desktop/src/debug.js#L60) 已补上 `ctx.water.reset()`，修复了上轮指出的水波气石涟漪漏退问题。

---

## 四、问题清单（按 P0 / P1 / P2 分级）

> **P0（阻塞签收）：0 项** · **P1（需修复方可签收）：0 项** · **P2（非阻塞打磨与工程收尾）：4 项**

| 级别 | 缸 / 机位 / 位置（或文件） | 现象与依据 | 建议处理 |
|---|---|---|---|
| **P2** | **九缸 · `cam_underwater_up.jpg`**<br>7 缸左视 `x 220–920, y 240–860`；`yururi`/`ashy` 右视 `x 1550–2220, y 160–680`<br>（[passes.wgsl.js:176-179](../../desktop/src/passes.wgsl.js#L176-L179)） | 换用带明亮白门的 `lythwood_room` HDRI 后，水下仰视中水面 TIR 经侧玻璃命中程序化深棕 `wood_floor`（`kf`）的区域，在白门与浅灰背墙之间形成一块边界极锐（`sp = 0.02`）的深棕色锯齿补丁，与上下白门形成突兀断层。 | 对缸外远射地板/HDRI 过渡放宽柔化带，或让 `roomRad0` 地板反射色向室内浅色环境略靠拢，减弱侧玻璃反射处的硬色块割裂。 |
| **P2** | **`iwagumi/cam_hero.jpg`** 左 `x 50–200, y 870–1100`、右 `x 2360–2520, y 860–1150`；**`donha/cam_hero.jpg`** 右 `x 2360–2520, y 890–1140` | 新版 `montecarlo` 不规则走茎外缘收缩后，沿侧玻璃镜像轴线露出较连续的点状暗泥斜缝，比上轮略显眼（中景未穿帮）。 | 在两缸贴近左右侧玻璃的草毯边缘补少量矮珍珠小斑块或略扩贴壁种植范围。 |
| **P2** | **`donha` / `iwagumi` 4K 性能余量**<br>（`.tmp/check/cache.json` `donha/perf`、`iwagumi/perf`） | 新草毯面数上升使 `donha/cam_oblique_45` 中位升至 `11.30 ms`（距 `12.0 ms` 门槛余 `0.70 ms`）、`iwagumi` 中位升至 `10.60 ms`；且全系仍未在 RTX 4070 档实测。 | 后续做 RTX 4070 档性能复核时优先测试 `donha` 与 `iwagumi`，必要时微调矮珍珠中远距 LOD 切换距离。 |
| **P2** | **归档数据与主报告未同步**<br>（[docs/desktop-phase3/README.md](README.md)、[verify/clauses.json](verify/clauses.json)、[verify/flicker.json](verify/flicker.json)、[verify/perf-4k.json](verify/perf-4k.json)） | 上述文件时间戳仍为 `11:33`（本轮四项改动前），与 `.tmp/check/cache.json` 最新数据（如 `garden/T6.1` 转绿、`reef/T6.2` 全过、新 4K 耗时与客厅 HDRI 说明）尚未同步。 | 待垂直同步帧间隔测试完成后，将 `.tmp/check/cache.json` 最新结果一并归档进 `verify/` 并更新 `README.md` 与 `docs/desktop-tank-realism-spec.md` 第 5.1 节。 |

---

## 五、本轮未能核实的内容

1. **9 个重录环绕视频**（[docs/desktop-phase3/video/](video/) 下 `14:05–14:07` 新产出的 9 个 `.mp4`）：按只读低负载约束未解码抽帧核验，未检查新草毯与客厅 HDRI 下动态视频是否存在新闪烁、拖尾或水面跳变（且 `iwagumi`、`yururi`、`ashy` 未跑 `T6.2`）。
2. **垂直同步下的帧间隔**（`verify/vsync-4k-*.json`）：正在另测，本轮未评。
3. **工具复跑与交互回归**：未启动网页或运行 `desktop/tools` 下任何脚本，自动化条款与性能结论均基于审阅源码及 `.tmp/check/cache.json` 指向的原始运行产物；造景编辑器交互未在本轮改动后重测（[editor/editor.json](editor/editor.json) 为 `09:02` 旧数据）。
4. **跨代硬件与实拍对照**：仍缺 RTX 4070 同级 4K 实测、IAPLC/ADA 实拍并排对照；[reef/cam_coral_blue.jpg](reef/cam_coral_blue.jpg) 蓝光帧中蓝吊仍恰好游出画幅，未在定稿静帧内直接目检其蓝光压暗表现。
5. **归档报表一致性**：因 [docs/desktop-phase3/README.md](README.md) 与 `verify/*.json` 尚未同步本轮结果，报表正文与最新数据的最终一致性需在归档更新后核对。
