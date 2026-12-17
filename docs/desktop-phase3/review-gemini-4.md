# Phase 3 第二轮复审 · 第二组 · Gemini 4 Neon（2026-12-17）

> 依据：[docs/desktop-tank-realism-spec.md](../../docs/desktop-tank-realism-spec.md)（第 3 节与 3.3 节 A1–A7 计分） · 上一轮原文：[docs/desktop-phase3/review-gemini-2.md](review-gemini-2.md) · 本轮报告：[docs/desktop-phase3/README.md](README.md)。
> 审查范围：`iwagumi`、`donha`、`yururi`、`ashy`、`classic`（含全部 2560×1440 定稿图 100% 原始像素核查与裁剪放大、[classic.mp4](video/classic.mp4) 与 [donha.mp4](video/donha.mp4) 抽帧核查）、全部校验 JSON/gz 原始数据一致性、量法与工具源码、6 项未过/临界条款裁定。

---

## 一、五缸复审结论总表

**总体结论：五口缸（`iwagumi`、`donha`、`yururi`、`ashy`、`classic`）全部正式「签收」。**

- 本轮无任何视觉或数据 **P0**，无阻塞签收的 **P1**。
- 上一轮四缸全部前置条件均已在源码、定稿图 100% 原始像素与原始证据包中核实落实；`classic` 经公共代码改动回归复核**无退步**，水面掠射反射、弯月面与游鱼 TAA 拖尾均有可见改善。
- 全系仍存在若干已明示的**非阻塞保留项 / P2**（如仅在 RTX 5070 Ti 测过、缺 IAPLC 实拍并排照、`debug.js` `reset()` 两处漏退状态、`flicker.py` 抽样步长与缓存键微瑕），详见第五、六节。

| 缸 | 结论 | 上一轮前置条件核查与本轮变更核实 | A1–A7 静态六项 / 全七项 |
|---|---|---|---|
| **ADA 岩组 `iwagumi`** | **签收** | ① `T2.2` 已补测全过（`soil`/`sand`/`full`）；② 编辑器公共缺陷（`spin` 串步、`outline` 跨缸沿坡面、`fish/world.js` `floor.refresh()`、重复 `heavy()`、404 报错）源码与 [editor.json](editor/editor.json) 全数核实修复；③ 附加修复：水上玻璃管截在 `WY`（[ada.js:64](../../desktop/src/shells/ada.js:64)），100% 核实 [cam_shell_pipe.jpg](iwagumi/cam_shell_pipe.jpg) 双截断口已消除；右侧玻璃反射暗土沟基本填平（仅零星露土）。 | **3** / A6 未录视频（P0=0） |
| **苔石山 `donha`** | **签收** | ① 已归档 [perf-4k-raw.json.gz](verify/perf-4k-raw.json.gz)（含 240 帧原始序列与每机位频率），且本轮 `cam_valley` P95 `11.0 ms`、`cam_substrate_cut` `10.6 ms`、全缸最差 `11.7 ms` 均远低于 `16.6 ms`；② `T5.3` 光柱冻结消融已归档 [t53-donha.py](verify/t53-donha.py) 与 [t53-donha.txt](verify/t53-donha.txt) 可独立复核；③ `T2.2` 已补测全过；④ [donha.mp4](video/donha.mp4) 重录为 12 秒 720 帧（绕 `cam_hero` 环绕、**完整入画水面**），补齐上轮 A6 水面盲区。 | **3** / **3**（P0=0） |
| **悠然 `yururi`** | **签收** | ① 已归档原始 `perf-4k-raw.json.gz`，`cam_wood_root` P95 `10.8 ms`（最差 `cam_oblique_45` `15.2 ms`，3 帧均值 P95 仅 `9.47 ms`）；② `T1.3①` 已通过 `dimBed()`（[debug.js:36-43](../../desktop/src/debug.js:36)）调暗全底床补测通过，石/木/草辐照度同步下降并精确复原；③ 100% 核实 [cam_left_water.jpg](yururi/cam_left_water.jpg) 左侧暗土沟与 [cam_underwater_up.jpg](yururi/cam_underwater_up.jpg) 右上黑边/淡青块均已**彻底消除**，570 簇细苔显著去除了沉木苔藓大卡片感；④ `T2.2`（`soil`/`full`）补测全过。 | **2** / A6 未录视频（P0=0，较上轮 3→2） |
| **灰色山脉 `ashy`** | **签收** | ① `T2.2` 已补测全过（`soil`/`sand`/`full`）；② 100% 核实 [cam_waterline.jpg](ashy/cam_waterline.jpg) 露水细枝 1–2 px 暗轮廓晕与 [cam_underwater_up.jpg](ashy/cam_underwater_up.jpg) 右上波形黑边均已**彻底消除**，左右侧玻璃泥粒“拉链缝”亦已填平；③ 公共编辑器与鱼群底床修复已验证；④ 本轮 `T5.3` `cam_hero/wood` 漏光 `5.53e-8` 已核实为 fp16 最小非规格化单位 1 ULP 取整，非真漏光。 | **1** / A6 未录视频（P0=0，较上轮 2→1） |
| **经典混养 `classic`** | **签收** | 公共代码回归核查**无退步**：① 10 项条款（含 `T3.1` 与 [T3.1-主脉描点.png](verify/T3.1-主脉描点.png) 核实 5 描点全精准落于主脉中心）**全过**；② 4K 性能中位 `7.80–9.60 ms`、P95 最高 `10.5 ms`；③ [cam_waterline.jpg](classic/cam_waterline.jpg) 掠射倒影与弯月面明显升级，[classic.mp4](video/classic.mp4) 游鱼 TAA 尾迹明显收敛；④ `dof1`/`dof0` 对照硬景微纹理锐利无糊平。 | **2** / **2**（P0=0） |

---

## 二、A1–A7 计分表（五缸 × 7 项，100% 原始像素核查）

> 口径同规格书 3.3 节：`0` = 无可察觉程序化破绽，`1` = 仅 100% 极近景可察觉轻微人工规律（中景不出戏），`2` = P0 一票否决。五缸 **P0（2 分项）均为 0**。

| 编号 | 检查项 | `iwagumi` | `donha` | `yururi` | `ashy` | `classic` | 100% 原始像素核查证据（图名与像素坐标，均基于 2560×1440 定稿图） |
|---|---|---:|---:|---:|---:|---:|---|
| **A1** | 平铺重复感 | **0** | **0** | **0** | **0** | **0** | 五缸 `sand.jpg`、硬景、3D 底床颗粒、柜体木皮与灰泥墙 100% 放大均无周期单元，且全部通过 `T2.2`。 |
| **A2** | 规则几何原语感 | **1** | **1** | **1** | **0** | **1** | **`iwagumi`**：[cam_plant_macro.jpg](iwagumi/cam_plant_macro.jpg) `x 200–1000, y 760–1360` 矮珍珠 `carpet` 为薄平椭圆片配直茎（非主体，≤1）。<br>**`donha`**：[cam_plant_macro.jpg](donha/cam_plant_macro.jpg) `x 800–1600, y 880–1420` 矮珍珠与珍珠草薄片直茎。<br>**`yururi`**：[cam_plant_macro.jpg](yururi/cam_plant_macro.jpg) `x 640–1200, y 560–920` 茎草薄平对生片（沉木苔藓改 570 细簇后 `x 640–1440, y 320–920` 已无大蕨叶卡片感）。<br>**`ashy`**：无 `carpet` 与小叶茎草，阔叶/缎带草/板岩/灰白沉木全 0。<br>**`classic`**：[cam_plant_macro-dof1.jpg](classic/cam_plant_macro-dof1.jpg) `x 1350–2500, y 1120–1440` 右下矮珍珠与 `x 50–780, y 350–1150` 左侧珍珠草极近景薄片（非主体，≤1）。 |
| **A3** | 公式纹理感 | **0** | **0** | **0** | **0** | **0** | 五缸扫描石材、沉木、苔毯、柜体与叶片均无正弦条纹、规则白筋或高频雪花噪点。 |
| **A4** | 硬穿插 / 摆拍感 | **1** | **1** | **1** | **1** | **1** | **`iwagumi`**：[cam_shell_pipe.jpg](iwagumi/cam_shell_pipe.jpg) `x 1250–1300, y 490–530` 水面玻璃管断口**已修平**；[cam_hero.jpg](iwagumi/cam_hero.jpg) `x 2410–2520, y 880–1140` 右侧镜像缝暗沟已打散，仅余 4–5 处零星露土颗粒。<br>**`donha`**：[cam_wood_root.jpg](donha/cam_wood_root.jpg) `x 1220–1265, y 55–105` 峰顶棱线极少量苔簇外悬；[cam_substrate_cut.jpg](donha/cam_substrate_cut.jpg) `x 1480–1550, y 460–540` 坡面零星露土。<br>**`yururi`**：[cam_left_water.jpg](yururi/cam_left_water.jpg) `x 0–560, y 900–1440` 左侧暗土沟**已彻底填平**；仅剩 [cam_hero.jpg](yururi/cam_hero.jpg) `x 2410–2500, y 980–1160` 右侧镜像极窄一溜露土，及 [cam_waterline.jpg](yururi/cam_waterline.jpg) `x 755–795, y 610–670` 露水枝梢缺局部毛细液面爬升。<br>**`ashy`**：[cam_plant_macro.jpg](ashy/cam_plant_macro.jpg) `x 0–560, y 580–1440` 与 [cam_wood_root.jpg](ashy/cam_wood_root.jpg) `x 2040–2560, y 680–1440` 侧玻璃“拉链缝”**已彻底填平**；仅余 [cam_wood_root.jpg](ashy/cam_wood_root.jpg) `x 1420–1630, y 750–850`、`x 1720–1910, y 520–620` 两处抓石根梢小缝（正面不可见）。<br>**`classic`**：[cam_substrate_cut.jpg](classic/cam_substrate_cut.jpg) `x 830–960, y 435–525`（同见 [cam_wood_root-dof1.jpg](classic/cam_wood_root-dof1.jpg) `x 1775–1880, y 1035–1115`）沉木枝梢下方斜坡白砂上的单块棱角碎石，底部虽接触砂丘，但因石底尖角与坡面投影，100% 近景仍略显微搭挂感（中景不出戏）。 |
| **A5** | 塑料 / 无源发光感 | **0** | **0** | **0** | **0** | **0** | 五缸零假自发光、AgX 色调与高光层次自然，无死白溢出或荧光塑料绿。 |
| **A6** | 周期性动态感 | **未测** | **0** | **未测** | **未测** | **0** | **`donha`**：[donha.mp4](video/donha.mp4)（1920×1080@60fps，720 帧 12 s，绕 `cam_hero` 环绕并完整入画水面）抽帧 100% 核查，水面弯月面波纹柔和无等距条纹、3D 泥砂与苔石零闪烁、鱼游流畅。<br>**`classic`**：[classic.mp4](video/classic.mp4)（720 帧 12 s）连续帧 `f200–f202` 100% 核查，游鱼后缘 TAA 拖尾仅剩 2–4 px 极淡残影，较上轮明显收敛；水面波纹与草丛摆动自然无周期闪烁。其余三缸无视频、未跑 `T6.2`。 |
| **A7** | 空间割裂感 | **1** | **1** | **0** | **0** | **0** | **`iwagumi`**：[cam_underwater_up.jpg](iwagumi/cam_underwater_up.jpg) `x 1020–1140, y 680–950` 水下进水管仍有网格抖动且后方水面/侧镜反射可见一小块矩形截断，左墙偏空。<br>**`donha`**：[cam_underwater_up.jpg](donha/cam_underwater_up.jpg) 顶面右半平灰块已明显柔和，但主峰背后 `x 1040–1140, y 640–720` 同现一小块进水管反射矩形截断。<br>**`yururi`**：[cam_underwater_up.jpg](yururi/cam_underwater_up.jpg) `x 1760–2560, y 0–640` 右上黑边描线与淡青纯色块**已彻底消除**，改呈柔和绿植倒影，降至 0 分。<br>**`ashy`**：[cam_waterline.jpg](ashy/cam_waterline.jpg) `x 1960–2560, y 540–1140` 露水细枝 1–2 px 暗轮廓晕与 [cam_underwater_up.jpg](ashy/cam_underwater_up.jpg) `x 1800–2560, y 0–620` 右上黑边**均已彻底消除**，降至 0 分。<br>**`classic`**：全部机位（含 `cam_waterline`、`cam_underwater_up`）落地感、水线倒影与鱼群光影融合均无破绽。 |
| **静态六项合计** | （不含 A6） | **3** | **3** | **2** | **1** | **2** | 全部满足 **P0 = 0**，且总分较旧版基线大幅下降（75%–92%）。 |

---

## 三、报告数字与原始数据一致性核对

通过独立脚本（`.tmp/review3b/audit_data.py` 与 `.tmp/review3b/check_readme.py`）对 [docs/desktop-phase3/README.md](README.md) 中全部表格与正文数字逐项回算核对，结果 **100% 一致，未发现篡改、拼凑或口径偷换**：

1. **4K 性能汇总表（9 缸 86 机位）**：报告表格与 [perf-4k.json](verify/perf-4k.json) 逐行一致（9/9 行 0 偏差），且 [perf-4k.json](verify/perf-4k.json) 86 个机位的 `[中位, P95]` 与 [perf-4k-raw.json.gz](verify/perf-4k-raw.json.gz) 中 240 帧原始 `ms` 数组按 `perf.py:61-64`（`sorted(t)[ceil(0.95*n)-1]`）回算完全吻合。
   - 频率遥测核查：9 缸测试期间 `nvidia-smi` GPU 频率全程维持 `2490–2925 MHz`、显存 `14001 MHz`，CPU `PROCTHROTTLEMAX` 为 `[100, 100]`，无降频作弊。
   - 正文点名对照：整改后 `donha/cam_valley` P95 = `11.0 ms`、`donha/cam_substrate_cut` = `10.6 ms`、`yururi/cam_wood_root` = `10.8 ms`，与原始数据完全一致；`ashy` 最慢中位 `cam_fallen` 与 `cam_wood_root` 并列 `9.10 ms`（`cam_fallen` P95 更高 `10.4` vs `10.2`），报告记 `cam_fallen` 合理。
   - 补充发现：[perf-4k-raw.json.gz](verify/perf-4k-raw.json.gz) 仅跑了 `--modes official`（不含 `manual` 的 `cpuSubmit` 与 `gpu` 时间戳）；[vsync-4k-1.json](verify/vsync-4k-1.json) / [vsync-4k-2.json](verify/vsync-4k-2.json) 仍为整改前 7 机位 × 2 轮 × 1200 帧 = 16,800 帧（0 帧 >25 ms），与报告声明完全一致。
2. **条款矩阵（9 缸 × 10 条 = 90 格）**：与 [clauses.json](verify/clauses.json) **90/90 完全一致**。
   - 上轮归因错误的 `pond` / `garden` `T1.2` 已在 [zen.js:108](../../desktop/src/shells/zen.js:108)、[ming.js:68](../../desktop/src/shells/ming.js:68) 补传 `y0: top - T/2`，本轮 `table` 取样分别达 `2832`、`7068` 像素，调光比精确 `1 / 0.5 / 0.25 / 1`，均已通过。
   - `donha` `T5.3` 正文均值 `1.27/255`（原始 `1.2733`）、冻结光柱前 10 均值 `-0.006`，与 [clauses.json](verify/clauses.json) 及 [t53-donha.txt](verify/t53-donha.txt) 完全一致。
   - `ashy` `T5.3` 正文 `0.06/255`（原始 `0.05596`）与漏光 `5.5e-8`（原始 `5.5301189405554396e-08`）完全一致。
3. **T6.2 抗闪烁表（3 缸 × 12 段 = 36 行）**：与 [flicker.json](verify/flicker.json) **36/36 完全一致**（跳变率、P99、通过判定 0 偏差）。
4. **编辑器实机验证**：与 [editor.json](editor/editor.json) 完全一致——拖动中位 `16.70 ms` / P95 `16.80 ms`、贴壁/贴壁旋转/贴壁放大最小离玻璃 `0.005` 且单次重算（`[162]`、`[145]`、`[128] ms`）、满缩放再滚 `步数增加: 0 / 重算: []`、鱼群床面松手重算最大误差由 `0.0580` 精确恢复至 `0.00137`、快速换选间隔 `67 ms`（报告记“约 0.1 s”）分记 2 步且逐步撤销完全还原、控制台 `报错: []`。

---

## 四、量法与工具改动专项审查

### 1. `flicker.py` 与 `flicker_base.py`（T6.2）

- **OpenCL 显卡光流（[flicker.py:45-64](../../desktop/tools/flicker.py:45)）**：**数学等价，可接受。** `cv2.UMat` 走 OpenCL 计算 `DISOpticalFlow`（`PRESET_MEDIUM`）与 `INTER_CUBIC / BORDER_REPLICATE` 重映射，前后向一致性掩码 `< 1.0` 与浮点二阶差分公式均未变，且新旧两版走完全同一函数。
  - 微瑕（P2）：模块级 `_grid`（L42/L48-50）跨 2 条 `gpu` 线程共享同一个 `cv2.UMat` 且无锁初始化，建议挪入线程局部 `_own`；L86–88 残留未使用的死函数 `grab(cdp)` 且引用了未导入的 `base64`。
- **环绕段每 6 组抽 1 组（`STRIDE = 6`，[flicker.py:26](../../desktop/tools/flicker.py:26)、[L159](../../desktop/tools/flicker.py:159)）**：**整体可接受，未放水。** `orbit-60` 抽 10 组（约 2000 万有效像素），`orbit-180` 抽 30 组（约 5800 万有效像素），新旧抽样帧号严格一致，且环绕段新版 P99（`6–28`）远优于旧版（`14–33`），没有踩线风险。
  - 微瑕（P2）：`STRIDE = 6` 恰好是侧灯动态阴影 3 帧轮换周期（[lamps.js:35](../../desktop/src/lamps.js:35)）与 GI 2 帧交替周期（[gi.js:205](../../desktop/src/gi.js:205)）的公倍数，导致三帧中权重为 `-2` 的中心帧 `b` 恒落在同一相位；建议后续改为互质步长 `5` 或 `7`。
- **旧版基线统计存盘复用（[flicker.py:130-139](../../desktop/tools/flicker.py:130)、[L187-208](../../desktop/tools/flicker.py:187)）**：**在固定 1080p 下严密可信。** 缓存键覆盖了 `package-lock.json`、`index.html`、`src/**`、`public/**`（大小与 mtime）、`flicker.py`、`flicker_base.py`、`STRIDE`、`WARM`、场景名及逐帧 `record`（机位、全部鱼体 16 浮点实例矩阵、时间戳）；且 [flicker_base.py:74](../../desktop/tools/flicker_base.py:74) 灰度换算 `((R*19595 + G*38470 + B*7471 + 32768) >>> 16)` 与新版 [debug.js:70](../../desktop/src/debug.js:70) 及 `PIL.convert('L')` 逐位一致。
  - 微瑕（P2）：缓存键漏含视口宽高 `r.w × r.h`（若未来以非 1080p `--size` 运行会误命中 1080p 基线 `.npz`）。

### 2. `driver.py` 显存直读与 `verify.py` 一页连跑

- **显存直读（[driver.py:78-127](../../desktop/tools/driver.py:78)、[debug.js:63-77](../../desktop/src/debug.js:63)、[pipeline.js:102](../../desktop/src/pipeline.js:102)）**：**完全可信，无放水。** `shot()` 经 `pipe.present(shotRT)` 复跑与上屏完全相同的 `out` 全屏通道（所读 `dof.rt` 与 `bloomRT` 均非双缓冲，成片与画布逐像素一致），且 `luma()` 的 `Math.ceil(w/64)*64` 与 `unpack()` 均正确处理了 WebGPU 256 字节行对齐。
- **其余工具改进复核**：`tiling.py`（T2.2）`flatten()` 仅按场景确定性砂路权重 `path` 分 32 档去均值，不抹除周期纹理，同时对纯泥/纯砂区不扣直接测，且 9 个“砂路+平铺/条纹”新反例全抓获（已独立运行全部 9 个工具 CPU `check()` 100% 通过）；`caustic.py`（T5.3）已修复上轮发现的数组 `def.s` 排序 `NaN` 漏洞，改为机位像素最多主件；`bounce.py`（T1.3①）支持无化妆砂缸调暗全底床；`emission.py`（T1.3②）改按 `HX*2 × (TH-WY)` 与 `LAMP_Y` 识别光源并补齐白名单反例；`vein.py`（T3.1）已归档 [T3.1-主脉描点.png](verify/T3.1-主脉描点.png) 核实 5 描点全部精准落在主脉上。

### 3. `desktop/src/debug.js` `mark()` / `reset()` 漏退状态审计（重点发现 2 处漏洞）

逐项核对 [debug.js:50-61](../../desktop/src/debug.js:50) 与 [verify.py:11-53](../../desktop/tools/verify.py:11)，**确认对本次交付数据未造成条款误过，但存在 2 处明确的漏退状态漏洞（列为 P2 工具加固项）**：

1. **水波气石涟漪状态未退回（[waves.js:83-90](../../desktop/src/waves.js:83) 的 `R[0..7]`、`ri`、`next`、`rng(99)`）**：
   - 在 `check.py full` 的实际执行顺序中，`T5.3`（`caustic.py`）排在 `T5.1`（`waves.py`）之前同页连跑。`T5.3` 把 `clock.t` 从 `20.017` 推至 `24.017`（+4.0 s），将 `waves.js` 内部 `next` 推至约 `24.2`；随后 `reset()` 将 `clock.t` 倒回 `20.017`，因 `20.017 >= 24.2 - 5` 未触发 [waves.js:89](../../desktop/src/waves.js:89) 的 `if(time < next - 5) next = 0`，导致随后整个 `T5.1` 的 180 帧（`20.017 → 23.017`）内 `while(time >= next)` **一次也不会执行**，新气泡涟漪全部缺失。
   - **为何未导致本次误过**：主波谱 40 个分量独立运行不受影响，且气石位于缸角 `(1.6, 0.55)`；缺少局部非周期气泡涟漪反而略微不利于降低波面相关性，不会放水。但违背了 `reset()` “与新开一页结果相同”的设计前提。
2. **鱼群模拟内部状态未退回，只退回了 GPU 实例数组 `s.view.inst`（[debug.js:52,59](../../desktop/src/debug.js:52)）**：
   - `reset()` 未恢复 `s.sim`（`pos`/`vel`/`yaw`/`bank`/`smv`/`still`/`cling`）、`s.view`（`gait`/`phase`/`stuck`/`ok`）与全局 `seedRandom`。
   - **为何未污染本次交付**：`check.py full`（[check.py:33](../../desktop/tools/check.py:33)）把 `T6.2` 拆到独立的 `check.py flicker` 运行，`3.4` 之前的 8 个条款均只调 `still()` 不推进鱼群，因此本次交付的 `3.4` 是在干净开场状态跑完的。
   - **潜藏误过风险**：若直接运行无参 `python desktop/tools/verify.py`（默认全跑 11 条），因 `T6.2` 未列入 [verify.py:14](../../desktop/tools/verify.py:14) 的 `LAST`，`T6.2` 会在 `3.4` 之前同页推进 480+ 帧鱼群，再经 `reset()` 只倒回 `inst` 不倒回 `sim`，导致 `3.4` 跑在位置/速度错配的篡改轨迹上，可能漏检确定性穿模。
3. **其余状态核查确认安全**：`lamps.invalidate()` 置 `dirty = 1` 强制重画三灯深度图；`clearGI()` 清零 `sh` 并置 `age = 0`（首帧 `h = 1.0` 全覆写 `shW`）与 `pipe.cut()`（置 `reset = 1`，隔断 `taa` 历史、`dof` 焦点与 `bloomRT` 反馈）；`aquascape.js:21` 全缸物件 `frustumCulled = false`，故 `T2.2` 未重摆 `pose` 也不会误剔除底床；`blueOn` 与 `lampCol/room/blue` 在 `reset()` 中同步还原。

---

## 五、六项未过 / 临界条款裁定

| # | 条款与对象 | 复核事实与量化依据 | 审查裁定 |
|---|---|---|---|
| **1** | **ADA 四缸 T1.2**（无外露台面，取样像素为 0） | [ada.js:77](../../desktop/src/shells/ada.js:77) `over = 0.010`（2.6 mm 齐平无台面），像素为 0 属真实物理结构；四缸 `wall`（约 11.8 万 px）与 `shadow`（412–451 px）四档调光比均为精确 `1.000 : 0.500 : 0.250 : 1.000`，`causticDelta.wall > 0`，`additive = 0`，`gap = -2.86e-8`；且 `pond`/`garden` 漏传 `y0` 已修并通过。 | **不算阻塞（豁免通过）** |
| **2** | **ADA 四缸 T5.1**（三盏等距吊灯倒影成峰 `0.927`，法线过 `0.663`） | 四缸 `normal` 空间自相关最大峰 `0.663 < 0.75`、时间最大互相关 `0.972 < 0.98`、帧对最大相关 `0.984 < 0.999`，水波本身完全非周期；`highlight` `0.927` 峰系 [ada.js:41](../../desktop/src/shells/ada.js:41) 三盏等距吊灯（`x = -1.38, 0, 1.38`）的真实镜面成像，非波纹条带。 | **不算阻塞（豁免通过）** |
| **3** | **`donha` T5.3**（`1.273/255`，漏光 `0`） | 全部 4 个背阴区直射光 `leak` 严格为 `0.0`，另 3 区亮度差均 `≤ 0.65/255`；独立复核 [t53-donha.py](verify/t53-donha.py) 与 [t53-donha.txt](verify/t53-donha.txt)：同一背阴遮罩冻结光柱（`skip.add('volume')`）后，前 10 时刻均值由 `1.273` 降至 **`-0.006`**（全 20 时刻 `-0.026`，标准差 `2.804 → 0.101`），确证差值来自前景晃动体积光柱的采样方差，非阴影漏光。 | **不算阻塞（豁免通过）** |
| **4** | **`ashy` T5.3**（`cam_hero/wood` 漏光 `5.53e-8`） | 核查 [passes.wgsl.js:249](../../desktop/src/passes.wgsl.js:249) `if(s <= 0.0) continue;` 在阴影为 0 时焦散不可能进入直射光；精确验算 `2^-24 × (float32(0.2126) + float32(0.7152)) = 5.5301189405554396e-08`，与 [clauses.json](verify/clauses.json) 逐位一致到第 16 位有效数字。确系半精度浮点（fp16）最小非规格化正数 1 ULP 的取整边界（且主木 `cam_hero/main` 与 `cam_wood_root` 全区 `leak = 0.0`，画面差仅 `0.056/255`）。 | **不算阻塞（豁免通过）** |
| **5** | **T6.2 四段 P99 比旧版高 1–2**（`classic`/`reef` `oblique_45-fixed-60` 7 vs 6 / 6 vs 5；`planted` `wood_root-fixed-60/180` 27 vs 25） | 全部 36 段跳变像素率 `≤ 0.81%`（门槛 `< 1%`），18 段环绕段 P99 全部显著优于旧版（降 10%–70%）。`classic`/`reef` 固定 60 帧仅差 1 灰阶且 180 帧即与旧版打平（7 vs 7、6 vs 6）；`planted` `cam_wood_root` 满屏高频细草随流摆动，新版解析度远高于旧版模糊团块，仅高 2 灰阶且同机位环绕补偿段（`28 vs 31`、`21 vs 27`）显著领先旧版。 | **不算阻塞（豁免通过）** |
| **6** | **`iwagumi` `cam_oblique_45` P95 三次测得 `16.1 / 16.5 / 16.6 ms`**（门槛 `16.6`） | 三次实测均未越过 `16.6 ms` 门槛；核查 [perf-4k-raw.json.gz](verify/perf-4k-raw.json.gz) 原始 240 帧序列，第 13–24 帧清晰呈 `10.0, 16.1, 2.1, 7.8, 16.0, 2.1, 9.6, 16.1, 2.4, 7.9, 16.5, 2.8` 的关垂直同步 3 帧提交扎堆节拍——该机位中位仅 **`8.90 ms`**，**3 帧滑动平均中位 `9.00 ms`、P95 仅 `9.40 ms`、最大 `11.50 ms`**（等效 ~111 FPS），绝非 GPU 算力见顶。 | **在 RTX 5070 Ti 标定机上不算阻塞（放行）；保留 RTX 4070 档未实测的 P2 备忘** |

---

## 六、问题清单（按 P0 / P1 / P2 排序）

> **P0 数量：0** · **P1 数量：0**（仅将真正影响签收的列为 P0/P1，以下均为不阻塞本次 Phase 3 签收的 P2 改进与工具加固项）。

| 级别 | 位置（文件行号 / 图名坐标） | 现象 | 建议改法 |
|---|---|---|---|
| **P2** | [debug.js:50-61](../../desktop/src/debug.js:50)、[waves.js:83-90](../../desktop/src/waves.js:83)、[verify.py:14,51](../../desktop/tools/verify.py:14) | ① `reset()` 未退回 `waves.js` 的 `R`/`ri`/`next`/`rng(99)`，导致同页在 `T5.3` 后跑 `T5.1` 时气石新涟漪整个 180 帧未触发；② `reset()` 只退回 `fish` 的 `view.inst` 而未退回 `sim` 内部状态，若直接运行无参 `verify.py`（`T6.2` 排在 `3.4` 前），`3.4` 会跑在错配的鱼群状态上。 | `waves.js` 增加 `reset()` 重置 `R/ri/next/rng` 并在 `debug.js:reset()` 中调用；`verify.py` 对 `T6.2` 与 `3.4` 强制 `r.open(b)`（或将 `T6.2` 移至 `LAST` 末尾且其后不复用页面）。 |
| **P2** | [flicker.py:26,42,86,187](../../desktop/tools/flicker.py:26) | ① 旧版基线 `.npz` 缓存键未包含视口分辨率 `r.w × r.h`；② 环绕段 `STRIDE = 6` 与侧灯 3 帧/GI 2 帧轮换同频相位锁定；③ `_grid` 模块级 `UMat` 跨双线程无锁共享；④ `grab(cdp)` 死代码引用了未导入的 `base64`。 | 缓存键加入 `f'{r.w}x{r.h}'`；`STRIDE` 改为互质数 `5` 或 `7`；`_grid` 迁入 `_own` 线程局部存储；删除死函数 `grab`。 |
| **P2** | [iwagumi/cam_underwater_up.jpg](iwagumi/cam_underwater_up.jpg) `x 1020–1140, y 680–950`；[donha/cam_underwater_up.jpg](donha/cam_underwater_up.jpg) `x 1040–1140, y 640–720` | 水下仰视机位中，左侧玻璃进水管仍有抖动颗粒感，其背后水面/侧镜反射处残留一小块硬矩形截断。 | 排查 ADA 缸侧玻璃外灯箱/管件在水下反射回退中的边界裁切，平滑过渡边缘。 |
| **P2** | [classic/cam_substrate_cut.jpg](classic/cam_substrate_cut.jpg) `x 830–960, y 435–525`；[iwagumi/cam_hero.jpg](iwagumi/cam_hero.jpg) `x 2410–2520, y 880–1140`；[yururi/cam_hero.jpg](yururi/cam_hero.jpg) `x 2410–2500, y 980–1160` | `classic` 沉木梢下斜坡单块碎石 100% 近景略显底尖搭挂；`iwagumi` / `yururi` 右侧玻璃镜像缝偶有零星露土。 | 适当加深斜坡碎石下沉量（或沿最平底面朝下），在 `iwagumi`/`yururi` 右侧贴壁补少量小块草毯。 |
| **P2** | 性能与跨题材完备性（[perf-4k-raw.json.gz](verify/perf-4k-raw.json.gz)、[README.md:27,49](README.md:27)） | ① 全系 4K 性能仅在 RTX 5070 Ti 上测过（尚未在较低档 RTX 4070 上复核，`donha/cam_oblique_45` 在 5070 Ti 中位已 `10.65 ms`），且原始包只含 `official` 模式、无 `gpu`/`cpuSubmit` 分项与整改后 vsync 回归；② `iwagumi`/`yururi`/`ashy` 无环绕视频、`planted` `cam_wood_root` 固定段未附差异热图。 | 后续如有 RTX 4070 实机，优先复核 `donha`/`iwagumi`/`yururi` 重机位并保留 `manual`/`gpu` 模式日志；视需要补录其余 ADA 缸短环绕视频以闭环 A6。 |
