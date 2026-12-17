# Phase 3 第二轮复审 · 第一组（`reef` / `garden` / `planted` / `pond`）

复审时间：2026-12-17 · 依据：[desktop-tank-realism-spec.md](../../docs/desktop-tank-realism-spec.md)（第 3 节、3.3 节 A1–A7） · 上轮基线：[review-gemini-1.md](review-gemini-1.md) · 本轮报告：[README.md](README.md)

---

### 一、明确结论（四缸逐缸裁决）

| 缸 | 上轮结论 | 本轮结论 | 核心依据 |
|---|---|---|---|
| **reef（珊瑚礁）** | 不签收 | **签收** | 上轮唯一 P0（蓝光拱洞死黑）与全部视觉 P1（溢流盒/回水管 CAD 塑料感、海葵触手折角、`favites` 光滑裙边、`pocillopora` 根部悬空、侧玻璃砂面暗缝）均已扎实修好；无新增穿帮，9 项适用条款全过，[reef.mp4](video/reef.mp4) 零闪烁零拖尾（`P0 = 0`）。 |
| **garden（江南园林）** | 不签收 | **有条件签收** | 上轮两项 P0（明式柜四扇门克隆/镜像、陡坡拉丝与铁皇冠根茎悬空）及金鱼花纹雷同、桥脚平切、缺视频等 P1 均已彻底修复，[garden.mp4](video/garden.mp4) 极稳（`A6 = 0`）；`P0 = 0`。<br>**放行条件（2 项）**：① 消除整改新引入的 [cam_plant_macro.jpg](garden/cam_plant_macro.jpg)（`x 985–1100, y 950–1000`）铁皇冠叶片直穿前景实心灰石的穿模（P1）；② 修正 T6.1 检查工具对 `cam_foot` 等纯缸柜机位的主体标注/判定逻辑，使 `garden` T6.1 自动复测转绿（不放宽画质阈值）。 |
| **planted（荷兰草缸）** | 有条件签收 | **签收** | 上轮主要 P1（侧玻璃镜像泥粒暗沟、水线平灰）已修好，[cam_canopy_top.jpg](planted/cam_canopy_top.jpg) 顶缘白线显著淡化，9 项适用条款全过；100% 抽帧确认 [planted.mp4](video/planted.mp4) 密草与底砂零闪烁，鱼尾 TAA 软边进一步收敛；`P0 = 0`。 |
| **pond（锦鲤石庭）** | 有条件签收 | **签收** | 上轮缺失的 [pond.mp4](video/pond.mp4) 已补齐且动态极稳（`A6 = 0`），侧玻璃镜像暗缝与金鱼花纹雷同已修复，T1.2 台面高度已修正，9 项适用条款全过，四缸中静态与动态综合完成度最高（`P0 = 0`）。 |

---

### 二、A1–A7 计分表（100% 原始像素审片，静帧 2560×1440，视频 1920×1080）

> 规则：`0` = 无可察觉程序化破绽；`1` = 100% 极近景细看可察觉轻微破绽，中景不出戏；`2` = **P0 一票否决**。

| 缸 | A1 平铺重复 | A2 几何原语 | A3 公式纹理 | A4 硬穿插/摆拍 | A5 塑料/无源发光 | A6 周期性动态 | A7 空间割裂 | P0 数 | 扣分图名与像素坐标 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **reef** | 0 | 1 | 0 | 0 | **0**（↓2） | 0 | 1 | **0** | **A2=1**：[cam_plant_macro.jpg](reef/cam_plant_macro.jpg) `x 1020–1250, y 830–1050` 海葵下方局部活石面贴图略偏软，近看分枝珊瑚末梢仍见轻微面数上限（规格 3.3 允许极微末梢 ≤1）。<br>**A7=1**：[cam_wood_root.jpg](reef/cam_wood_root.jpg) `x 1340–1580, y 250–560` 前玻璃仍隐约反射旧摄影棚 HDRI 栏杆虚影；[cam_underwater_up.jpg](reef/cam_underwater_up.jpg) `x 0–750, y 0–1440` 侧玻璃外素墙偏空。 |
| **garden** | **0**（↓2） | 1 | 0 | **1**（↓1） | 0 | **0**（已验） | 1 | **0** | **A2=1**：[cam_bridge.jpg](garden/cam_bridge.jpg) `x 550–2050, y 400–1050` 石拱桥砖缝轮廓略规整（中景自然）；前景零星矮珍珠极近景偏薄。<br>**A4=1（新增 P1）**：[cam_plant_macro.jpg](garden/cam_plant_macro.jpg) `x 985–1100, y 950–1000`（及 [cam_wood_root.jpg](garden/cam_wood_root.jpg) `x 1525–1560, y 1240–1265`）左侧铁皇冠一片绿叶从前景灰石正中穿透而出；另 `x 480–580, y 1180–1370` 叶尖轻垂触白砂。<br>**A7=1**：[cam_underwater_up.jpg](garden/cam_underwater_up.jpg) `x 0–780, y 0–1440` 侧玻璃外素墙偏空。 |
| **planted** | 0 | 1 | 0 | **0**（↓1） | 0 | 1 | 1 | **0** | **A2=1**：[cam_plant_macro.jpg](planted/cam_plant_macro.jpg) `x 0–2560, y 1050–1440` 矮珍珠与 `x 1600–2400, y 550–1150` 圆叶草在 100% 微距下仍呈零厚度单面纸片（已知资产上限）。<br>**A6=1**：[planted.mp4](video/planted.mp4) 满屏细草与底砂 100% 零闪烁，但 `t=4.3s` 荷兰凤凰游过亮绿茎草（`x 1500–1900, y 360–660`）尾鳍尖仍有约 2–4 px 极轻微 TAA 软边，且 `T6.2` 固定段 `cam_wood_root-fixed-60/180` P99 为 `27`（旧版 `25`）。<br>**A7=1**：[cam_underwater_up.jpg](planted/cam_underwater_up.jpg) `x 0–820, y 0–1440` 侧玻璃外素墙偏空。 |
| **pond** | 0 | 0 | 0 | **0**（↓1） | 0 | **0**（已验） | 1 | **0** | **A7=1**：[cam_underwater_up.jpg](pond/cam_underwater_up.jpg) `x 0–760, y 0–1440` 侧玻璃外素墙偏空；[cam_waterline.jpg](pond/cam_waterline.jpg) 因宣纸水墨背景本底浅，水面带对比偏淡（光学属实）。 |

---

### 三、上轮意见逐条复核与环绕视频抽帧核验

#### 1. `reef`（珊瑚礁）逐条核对
- **P0 蓝光拱洞死黑 → 已彻底修好**：
  - 独立回读 [cam_coral_blue.jpg](reef/cam_coral_blue.jpg) 原始像素：整图 Rec.709 `lum < 2` 从上轮 `10.12%` 降至 **`0.15%`**，`lum < 5` 从 `17.32%` 降至 **`4.37%`**；上轮问题框（`x 0–750, y 380–1050`）中位亮度由 `3.4` 升至 **`15.4`**，`lum < 5` 由 `58.53%` 降至 **`12.66%`**；报告拱洞框（`x 100–800, y 560–930`）Rec.709 中位 **`16.1`**、`lum < 2 = 0.09%`、`lum < 5 = 10.68%`（Rec.601 中位 `16.0`、`<2 = 0.00%`、`<5 = 6.16%`）。右礁洞下（`x 1950–2300, y 750–1050`）亦可见紫/蓝活石孔洞与白砂反弹。
  - 代码核实 [gi.js:94,186-191](../../desktop/src/gi.js:94) 与 [voxelize.js:36,42](../../desktop/src/voxelize.js:36)：珊瑚荧光进入体素 GI 且总再发射量严格受 `1 - A.b` 能量守恒限制，`F.blue = 0` 时归零，未加假自发光或常数环境光。100% 裁剪确认洞壁包壳珊瑚与游经蝶鱼边界清晰自然。
  - **补充说明**：蓝吊 450 nm 窄带压暗已在 [fish/skin.js:67](../../desktop/src/fish/skin.js:67) 代码核实（`F.blue = 1` 时乘 `vec3(1, 0.80, 0.58)`），但本轮定稿 [cam_coral_blue.jpg](reef/cam_coral_blue.jpg) 该帧蓝吊恰好游出取景框，画面中未直接出镜。
- **P1 溢流盒与回水管纯灰 CAD 塑料 → 已修好**：100% 裁剪 [cam_waterline.jpg](reef/cam_waterline.jpg) `x 1680–2560, y 380–1180` 与 [cam_underwater_up.jpg](reef/cam_underwater_up.jpg) `x 2110–2300, y 170–350` 确认：溢流盒与回水管具注塑细粒与粗糙度起伏（[shells/reef.js:68-78](../../desktop/src/shells/reef.js:68)），水下有薄藻膜、水线处有湿暗带与弯月面反射、梳齿上方有盐渍，回水管末端改为中空鸭嘴口，已达 T2.3 / T4.1 要求。
- **P1 海葵触手低模折角、`favites` 光滑裙边、`pocillopora` 悬空 → 已修好**：100% 裁剪 [cam_plant_macro.jpg](reef/cam_plant_macro.jpg)（`x 780–1820, y 220–1020`）海葵触手已圆顺无折棱、粉色 `pocillopora` 贴紧岩面；[cam_wood_root.jpg](reef/cam_wood_root.jpg)（`x 400–1400, y 900–1440`）`favites` 底边已埋入扁片状珊瑚砂中。
- **P1 右侧玻璃镜像暗缝 → 已修好**：100% 裁剪 [cam_isle.jpg](reef/cam_isle.jpg) `x 1700–2560, y 750–1440`，斜向暗裂纹完全消失，砂粒连续过渡至玻璃反射轴。
- **视频 [reef.mp4](video/reef.mp4)**（1920×1080@60 fps，12.0 s，5585 kbps）：抽取 `f90–150` 与 `f240–300` 两段 60 帧，`flips > 15` 分别为 `0.0041%`、`0.0052%`；100% 连续 4 帧（蓝吊、蝶鱼、镰鱼与珊瑚砂）全程锐利无闪烁无 TAA 拖尾。

#### 2. `garden`（江南园林）逐条核对
- **P0 明式红木柜四扇门克隆且单门镜像 → 已彻底修好**：
  - 独立测量 [cam_cabinet.jpg](garden/cam_cabinet.jpg) 内芯门板 `d2 vs d3` 相关系数由上轮 `0.9514` 降至 **`0.0098`**，单门左右镜像相关系数由 `0.9535` 降至 **`-0.0060` / `-0.0073`**；[cam_hero.jpg](garden/cam_hero.jpg) 四扇门（含光照渐晕）两两相关系数 `0.24–0.34`，每扇门均呈自然独幅山水纹红木质感（代码见 [shells/ming.js:12,98](../../desktop/src/shells/ming.js:12)）。
- **P0 陡坡泥土竖向拉丝 + 铁皇冠根茎悬空 → 原问题已修好，但引入 1 处新穿模（P1）**：
  - 100% 裁剪 [cam_plant_macro.jpg](garden/cam_plant_macro.jpg) 确认：陡坡竖向拉丝完全消除、3D 泥粒密实覆盖，铁皇冠横走根茎已稳稳埋入坡面。
  - **新增破绽（P1）**：铁皇冠顺坡下沉后，其右侧一片下垂绿叶从前景小块灰石正中央硬生生穿出（[cam_plant_macro.jpg](garden/cam_plant_macro.jpg) `x 985–1100, y 950–1000`，在 [cam_wood_root.jpg](garden/cam_wood_root.jpg) `x 1525–1560, y 1240–1265` 亦隐约可见）。主视与斜视不可见，属近景特写 P1。另青花罐口处叶片（[cam_porcelain.jpg](garden/cam_porcelain.jpg) `x 1190–1245, y 700–760`）100% 放大确认仅轻掠罐沿外侧，未穿罐体。
- **P1 桥脚平切白砂 & 金鱼花纹雷同 & 红丁香被挡 → 均已修好**：
  - 100% 裁剪 [cam_substrate_cut.jpg](garden/cam_substrate_cut.jpg) 确认两侧桥脚均已出现柔和白砂堆沙裙边与侧翼泥砾过渡；
  - 100% 裁剪 [cam_waterline.jpg](garden/cam_waterline.jpg) `x 950–2150, y 900–1440` 确认 5 条金鱼红白斑纹各异（素红、白身红头、红身白肩等），克隆问题彻底解决；
  - [cam_bridge.jpg](garden/cam_bridge.jpg) 与 [cam_hero.jpg](garden/cam_hero.jpg) 红丁香已移至桥右，焦点层次更好。
- **视频 [garden.mp4](video/garden.mp4)**（1920×1080@60 fps，12.0 s，5146 kbps）：上轮缺失项已补齐；`f90–150`、`f240–300` 的 `flips > 15` 仅 `0.0014%`、`0.0028%`，100% 连续 4 帧锦鲤、金鱼、石桥与太湖石全程顺滑，零闪烁零 TAA 拖尾。

#### 3. `planted`（荷兰草缸）逐条核对
- **P1 侧玻璃镜像泥粒暗沟 → 已修好**：100% 裁剪 [cam_plant_macro.jpg](planted/cam_plant_macro.jpg) `x 0–800, y 650–1440` 及检查 [cam_hero.jpg](planted/cam_hero.jpg) `x 560–615, y 840–930`，双排泥粒暗沟已由牛毛毡与矮珍珠无缝填平。
- **P1 水面带平灰 & 仰视水面 → 已明显改善**：[cam_waterline.jpg](planted/cam_waterline.jpg) 已出现彩色草冠掠射倒影与微澜；[cam_underwater_up.jpg](planted/cam_underwater_up.jpg) 水面波纹与倒影层次丰富。
- **P1 俯视顶缘直白线 → 已淡化（降级 P2）**：100% 裁剪 [cam_canopy_top.jpg](planted/cam_canopy_top.jpg) `x 400–1800, y 0–260`，左 2/3 段 `y 75–80` 仍可见 1–2 px 极细淡白线，右段已断续淡出，不再扎眼。
- **视频 [planted.mp4](video/planted.mp4)**（1920×1080@60 fps，10.0 s，19494 kbps）：原始无光流补偿下 `f240–300` 翻转率虽高（5.48%），但叠加热图与 100% 连续 4 帧实证全部来自前景神仙鱼、荷兰凤凰游动及镜头扫过前玻璃泥粒；高密草尖与底砂本身零闪烁，仅游过亮绿茎草的荷兰凤凰尾鳍尖（`x 1500–1900, y 360–660`）可见 2–4 px 轻微 TAA 软边。

#### 4. `pond`（锦鲤石庭）逐条核对
- **P1 侧玻璃镜像暗缝 & 金鱼花纹雷同 → 均已修好**：100% 裁剪 [cam_plant_macro.jpg](pond/cam_plant_macro.jpg) `x 0–900, y 700–1440` 与 [cam_hero.jpg](pond/cam_hero.jpg) `x 1250–2000, y 480–800`，左侧泥粒饱满抵边无缝，金鱼条条斑纹不同，胡桃木格栅与穿榫细节保持标杆水准。
- **视频 [pond.mp4](video/pond.mp4)**（1920×1080@60 fps，12.0 s，5161 kbps）：上轮缺失项已补齐；`f90–150`、`f240–300` 的 `flips > 15` 仅 `0.0010%`、`0.0030%`，100% 连续 4 帧锦鲤、金鱼、青龙石与胡桃木格栅零闪烁、零 TAA 拖尾。

---

### 四、报告数字与 `verify/*.json` 一致性核对

逐项比对 [README.md](README.md) 与 [perf-4k.json](verify/perf-4k.json)、[clauses.json](verify/clauses.json)、[flicker.json](verify/flicker.json) 中四缸全部数据，**核心数值 100% 一致，无造假或错填**，仅发现 3 处细微表述差异：

1. **性能表（4 缸 40 机位，完全一致）**：
   - `planted`（9 机位）：`7.30–9.00 ms`，最差 P95 `11.1 ms（cam_oblique_45）`——一致；其中中位最慢 `9.00 ms` 为 `cam_wood_root` 与 `cam_plant_macro` 并列（报告只列前者）。
   - `reef`（10 机位）：`7.40–9.30 ms（cam_wood_root）`，最差 P95 `10.4 ms（cam_wood_root）`——完全一致。
   - `pond`（9 机位）：`7.30–9.60 ms（cam_plant_macro）`，最差 P95 `11.3 ms（cam_plant_macro）`——完全一致。
   - `garden`（12 机位）：`6.70–8.95 ms（cam_porcelain）`，最差 P95 `10.3 ms`——一致；其中最差 P95 `10.3 ms` 为 `cam_wood_root` 与 `cam_porcelain` 并列（报告只列前者）。
2. **条款表（4 缸 × 10 列，完全一致）**：`planted`、`reef`、`pond` 9 项适用条款全 `passed: true`（`T3.1` 仅跑 `classic`）；`garden` 仅 `T6.1` 因 `cam_foot` 的 `subject: 0` 判 `passed: false`，其余 11 机位全部 `black: 0, blocks: 0, passed: true`。
3. **T6.2 抗闪烁表（`planted` 12 段 + `reef` 12 段，共 24 行，0 处误差）**：全部跳变率（保留 2 位小数）、P99 及通过判定与 [flicker.json](verify/flicker.json) 逐行一致；`pond` 与 `garden` 未跑 `flicker.json` 与报告说明一致。
4. **单缸说明的轻微文稿出入**：
   - [reef/README.md:42](reef/README.md:42) 称 `sand.jpg` 是“砂床正射图，这轮砂没改，沿用旧图”，但实际归档的 [reef/sand.jpg](reef/sand.jpg) 是前低角斜视近景（非正射俯视），且已是新版扁片状珊瑚砂；
   - [README.md:154](README.md:154) 与 [reef/README.md:64](reef/README.md:64) 引用重拍前测得的拱洞统计（中位 `15.3`、`<5` 占 `13.2%`），最终快照 [cam_coral_blue.jpg](reef/cam_coral_blue.jpg) 实测更优（Rec.709 中位 `16.1`、`<5` 占 `10.68%`），与文中“含鱼位置差异”说明相符。

---

### 五、工具专项审查：`tiling.py` 与 `garden` T6.1 `cam_foot`

#### 1. 审 [desktop/tools/tiling.py](../../desktop/tools/tiling.py)（扣砂路轮廓是否会掩盖真的平铺重复）
- **总体裁定**：**做法合理、对本轮四缸结果可信，不会掩盖常规 2D 空间纹理平铺重复；但存在 2 处数学边界盲区，建议后续做轻度加固（P2）。**
- **合理性依据**：
  - 从 [clauses.json](verify/clauses.json) 可见，`pond`（`raw: share=0.1821, peak=4.43, repeat=0.123`）与 `garden`（`raw: share=0.1478, peak=4.51, repeat=0.120`）未扣砂路时仅因“中间大片白砂 + 两侧暗泥”造成的低频阶跃能量占比超 `0.10` 而失败，并非纹理重复。
  - `flatten(y, path)`（[tiling.py:31-35](../../desktop/tools/tiling.py:31)）仅按标量权重 `path(x,z) ∈ [0,1]` 分 32 档减去档内均值。在纯砂区（`path≈1`）与纯泥区（`path≈0`）各等价于减去一个常数，**数学上不可能消除任何空间周期 `(x, z)` 的贴图平铺或条纹**；且 `tiling.py` 同时独立检验纯泥框 `soil` 与纯砂框 `sand`，自检 `check()` 亦覆盖 8 组“砂路+平铺/条纹”反例并全部检出。
- **对抗测试检出的 2 处真实盲区**（脚本已存于 `.tmp/review3a/audit_tiling_clip.py`）：
  1. **沿 `path` 等值线的条带会被完全抹除**：由于 `flatten` 拟合了 32 档自由非参数函数 `f(path)`，若过渡带内出现严格随 `path` 权重周期振荡的等高线环纹（contour banding），会被 100% 扣掉（实测：`raw peak=12.36, repeat=0.98, passed=False` → `flattened peak=3.66, repeat=0.006, passed=True`）。
  2. **`full` 未做方差归一化，暗泥大周期平铺会被亮砂方差淹没**：白砂亮度方差远高于暗水草泥（约 6–10 倍）。当仅暗泥区存在周期 `k ≥ 128 px` 的平铺而白砂非周期时，`full` 会漏判（实测：`k=128` 时 `peak=5.18, repeat=0.11, passed=True`；`k=256` 时 `peak=3.69, passed=True`）。虽有 `soil` / `sand` 子框兜底，但部分缸的 `SAND` 子框极窄（如 `planted` 宽仅全缸 `5.3%`，约 51 px），若周期超过子框宽度仍需依赖 `full`。
- **加固建议（P2）**：`flatten` 改用单调/线性基（如对 `path` 或 `smoothstep(path)` 做 2 参数线性回归）替代 32 档自由均值，并在非空区域按标准差归一（或对纯砂/纯泥掩膜区分别做残差 FFT），即可同时堵死两处盲区。

#### 2. 审 `garden` T6.1 `cam_foot`「取不到样本」的裁定
- **根因定位**：
  - [debug.js:129-140](../../desktop/src/debug.js:129) 仅对 `tank.group.children` 赋予缸内实体标签；`exterior.children` 除 `wall`、`table`、`led`、`film` 外全部落入 `'室内'`，导致整个明式红木底柜、门板、马蹄足都被标成 `'室内'`。
  - [clip.py:35](../../desktop/tools/clip.py:35) 定义 `subject = ~np.isin(ids, ['空','室内','wall','table','led','film'])`。因此 `cam_cabinet` 与 `cam_joint` 仅因画幅边缘擦到一小条缸内水景才侥幸有样本（`110,584` / `269,029` 像素），底柜本体从未受检；而 [cams/garden.json:8](../../desktop/tools/cams/garden.json:8) 的 `cam_foot` 构图完全对准红木柜脚与木地板，不含任何 `tank.group` 像素，故 `subject = 0` 触发 `subject.any() == False` 判未过。
- **实图像素核验**：直接检测 [garden/cam_foot.jpg](garden/cam_foot.jpg)（2560×1440）：死白（`>=253`）占 **`0.0000%`**（最大值 209）；`<=3` 像素共 1,045 个（281 个 `2×2` 块），经坐标可视化确认 **100% 落在两扇柜门之间的极窄竖向门缝暗腔**（`x 235–854, y 47–730`），红木门板、牙条、马蹄足、侧山与木地板上 `<=3` 像素为 **0**，曝光与暗部层次完全合格。
- **正式裁定**：
  - **画质层面**：**不构成画质缺陷，不判 P0，不否决 `garden` 视觉质量。**
  - **工程与流程层面**：**不建议手工豁免留红，列为 `garden` 有条件签收的工具修正项**——在 [debug.js:135-139](../../desktop/src/debug.js:135) 将缸壳/底柜构件（不含 `room` 墙地与门后遮光暗盒 `shade`）从 `'室内'` 拆出标为 `'shell'` 并纳入 [clip.py:35](../../desktop/tools/clip.py:35) 的 `subject`（使 `cam_foot`/`cam_cabinet`/`cam_joint` 真正校验柜体死黑）；若坚持 T6.1 仅检缸内主体，则应在 `clip.py` 中对设计上不含水景的纯外观机位显式走 `exterior` 分支（只验 `white < 0.5%` 并在结果标明），避免工具自相矛盾报 `passed: false`。

---

### 六、本轮剩余问题清单（P0 / P1 / P2）

#### P0（一票否决项）
- **无（0 项）**。四缸 `P0 = 0`。

#### P1（影响有条件签收闭环，须修复后结案）
1. **`garden` · 整改新引入铁皇冠叶片直穿前景灰石（A4 = 1）**
   - **位置**：[garden/cam_plant_macro.jpg](garden/cam_plant_macro.jpg) `x 985–1100, y 950–1000`（[garden/cam_wood_root.jpg](garden/cam_wood_root.jpg) `x 1525–1560, y 1240–1265` 亦隐约可见）。
   - **现象**：左侧铁皇冠顺坡下沉后，一片下垂绿叶尖端直接从右侧前景小块灰石正中央穿透露出，形成明显硬穿模。
   - **建议改法**：在 [scenes/garden.js](../../desktop/src/scenes/garden.js) 中将该株铁皇冠略微向左后偏移或旋转朝向（避开前景灰石包络），顺带缓解同株左侧叶尖（`x 480–580, y 1180–1370`）垂落白砂的问题。
2. **`garden` · T6.1 工具对 `cam_foot` 主体归类漏检导致自动化未过**
   - **位置**：[debug.js:135-139](../../desktop/src/debug.js:135)、[clip.py:35](../../desktop/tools/clip.py:35)、[clauses.json](verify/clauses.json)（`garden.T6.1.cameras.cam_foot`）。
   - **现象**：缸柜与马蹄足被归入 `'室内'` 排除出 `subject`，`cam_foot` 因 `subject = 0` 判 `passed: false`。
   - **建议改法**：将缸壳/底柜（排除柜内暗腔 `shade`）独立标注为 `'shell'` 纳入 `subject`（或对纯外观特写机位显式走外观校验分支），重跑 `garden` T6.1 转绿。

#### P2（非阻塞项，可留后续迭代打磨）
3. **`tiling.py` 边界加固**：[tiling.py:31-35](../../desktop/tools/tiling.py:31) 的 32 档去均值会擦除沿 `path` 等值线的条带，且未按材料方差归一使 `full` 对暗泥大周期平铺敏感度偏低；建议改用低自由度回归 + 分区方差归一化。
4. **跨缸保留资产与语境缺口**：① [brown_photostudio_02.hdr](../../desktop/public/assets/hdris/brown_photostudio_02.hdr) 未换居家实拍 HDRI（`reef/cam_wood_root.jpg` `x 1340–1580, y 250–560` 仍见栏杆反射虚影）；② 各缸 `cam_underwater_up.jpg` 侧玻璃外素墙偏空；③ `planted` 微距矮珍珠/圆叶草单面薄片感及 `cam_canopy_top.jpg` 左顶缘 1–2 px 淡白线、`cam_wood_root-fixed` P99 `27 vs 25`（视觉零闪烁）；④ `reef/README.md:42` 对 `sand.jpg` 的文字描述修正；⑤ 规格 3.2/3.4 跨缸通用未验项（RTX 4070 同级 4K 实测、IAPLC/ADA 实拍并排对照、以及 `reef` 蓝光下蓝吊实拍出镜帧）。
