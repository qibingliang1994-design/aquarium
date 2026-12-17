# Phase 3 审查 · 第一组 · Gemini 4 Neon（2026-12-16，原文）

### 一、明确结论（五缸逐缸裁决）

| 缸 | 结论 | 核心依据 |
|---|---|---|
| **classic（经典混养）** | **有条件签收** | `P0 = 0`，Phase 0 主要视觉阻断（水下空路径波纹、前剖面泥砂）均已修复，景深克制且无边缘漏色；保留 4 处可接受的 P1（坡顶悬搭碎石、金鱼花纹雷同、鼠鱼/灯鱼轻微 TAA 拖尾、水线偏平）及未验证项待补。 |
| **planted（荷兰草缸）** | **有条件签收** | `P0 = 0`，无框超白玻璃切边、草街纵深与色阶层次出色；60 fps 近景环绕视频下细密草尖与底砂几乎零闪烁；保留侧玻璃镜像泥粒暗槽、矮珍珠微距纸片感、俯视顶缘细白线与小鱼轻微 TAA 软边（均为 P1）。 |
| **reef（珊瑚礁）** | **不签收** | **存在 1 项 P0（A5 = 2）**：`cam_coral_blue.jpg` 拱洞与左礁背阴区大面积死黑（`lum < 5` 占拱洞框 58.5%，吞噬活石轮廓与游鱼，与下方雪亮蓝砂严重光场脱节，T6.1 未过）；叠加 `cam_waterline.jpg` 溢流盒/回水管呈无纹理纯灰 CAD 塑料感（违反 T2.3）及海葵触手低模折角。 |
| **pond（锦鲤石庭）** | **有条件签收** | **静态画面完成度最高之一，`P0 = 0`**，胡桃木穿榫/木楔/竖格栅木纹自然无克隆、青龙石与水墨远山意境完整、锦鲤已实现条条不同花纹；因缺少 `pond.mp4` 及 `flicker.json` 数据（A6 未验），且留有侧玻璃镜像细缝与金鱼雷同花纹，故给有条件签收。 |
| **garden（江南园林）** | **不签收** | **存在 2 项一眼出戏的 P0（A1 = 2, A4 = 2）**：① 明式红木柜四扇落堂装板门为 1:1 克隆且每扇门内部左右镜像对称出“猫头鹰眼”鬼脸（相邻门相关系数 `0.9514`、单门镜像相关系数 `0.9535`），主视第一眼即破功；② `cam_plant_macro.jpg` 左上铁皇冠整条横走根茎悬空架在陡坡外，且整片陡坡裸露剧烈竖向拉伸的 2D 泥土斜墙贴图。 |

---

### 二、A1–A7 计分表（100% 原始像素审片，2560×1440）

> 规则：`0` = 无可察觉程序化破绽；`1` = 100% 近景细看可察觉轻微破绽，中景不出戏；`2` = **P0 一票否决**（第一眼即出戏）。

| 缸 | A1 平铺重复 | A2 几何原语 | A3 公式纹理 | A4 硬穿插/摆拍 | A5 塑料/无源发光 | A6 周期性动态 | A7 空间割裂 | P0 数 | 扣分图名与像素坐标（2560×1440；视频为 1920×1080） |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **classic** | 0 | 1 | 0 | 1 | 0 | 1 | 1 | **0** | **A2=1**：[cam_plant_macro-dof0.jpg](classic/cam_plant_macro-dof0.jpg) `x 100–900, y 400–1350` 浅绿珍珠草与 `x 1950–2560, y 1100–1440` 矮珍珠偏单面纸片。<br>**A4=1**：[cam_substrate_cut.jpg](classic/cam_substrate_cut.jpg) `x 835–950, y 450–540`（同 [cam_wood_root-dof1.jpg](classic/cam_wood_root-dof1.jpg) `x 1780–1880, y 1050–1130`）白砂坡顶多边形碎石仅底尖触坡；[cam_waterline.jpg](classic/cam_waterline.jpg) `x 200–2200, y 610–745` 枯枝穿水缺局部爬升。<br>**A6=1**：[classic.mp4](video/classic.mp4)（1080p）`x 720–950, y 600–650` 白色鼠鱼贴牛毛毡游过有 15–25 px TAA 拖尾，高速小灯鱼边缘略软。<br>**A7=1**：[cam_underwater_up.jpg](classic/cam_underwater_up.jpg) `x 1350–2560, y 0–550` 仰视水面偏平灰；[cam_hero.jpg](classic/cam_hero.jpg) `x 1020–1500, y 540–890` 两条红白金鱼斑纹近乎一致。 |
| **planted** | 0 | 1 | 0 | 1 | 0 | 1 | 1 | **0** | **A2=1**：[cam_plant_macro.jpg](planted/cam_plant_macro.jpg) `x 0–2560, y 1050–1440` 矮珍珠与 `x 1600–2400, y 550–1150` 圆叶草 100% 呈零厚度单面纸片。<br>**A4=1**：[cam_plant_macro.jpg](planted/cam_plant_macro.jpg) `x 0–270, y 650–1360`（同 [cam_hero.jpg](planted/cam_hero.jpg) `x 560–615, y 840–930`）沿左侧玻璃镜像出现整齐双排深褐泥粒暗沟；[cam_canopy_top.jpg](planted/cam_canopy_top.jpg) `x 0–2560, y 75–80` 顶缘贯通笔直细白线。<br>**A6=1**：[planted.mp4](video/planted.mp4) 草尖与砂粒零闪烁，但小鱼贴红绿密草游过边缘有轻微 TAA 软边（`x 1300–1420, y 420–530`），且 `cam_wood_root-fixed` 原始 P99 略超旧版 2 级（27 vs 25）。<br>**A7=1**：[cam_underwater_up.jpg](planted/cam_underwater_up.jpg) `x 0–820, y 0–1440` 侧玻璃外素墙偏空；[cam_waterline.jpg](planted/cam_waterline.jpg) 水面带偏平灰。 |
| **reef** | 0 | 1 | 0 | 1 | **2** | 0 | 1 | **1** | **A2=1**：[cam_plant_macro.jpg](reef/cam_plant_macro.jpg) `x 880–1790, y 270–800` 海葵触手低模多边形棱角与橡胶柱感，`x 1020–1250, y 830–1050` 活石偏糊；[cam_wood_root.jpg](reef/cam_wood_root.jpg) `x 550–800, y 1220–1280` `favites` 底边光滑无孔裙边。<br>**A4=1**：[cam_isle.jpg](reef/cam_isle.jpg) `x 2110–2560, y 880–1340` 右侧玻璃镜像在白砂上切出斜向细暗裂纹；[cam_waterline.jpg](reef/cam_waterline.jpg) `x 1765–1910, y 420–880` 回水管直插水面零弯月面爬升；另自报右悬台粉色 `pocillopora` 根部约 30% 未贴石。<br>**A5=2（P0）**：[cam_coral_blue.jpg](reef/cam_coral_blue.jpg) `x 0–750, y 380–1050` 拱洞大面积死黑吞噬石缘与蝶鱼（`x 520–680, y 560–760`），`x 630–900, y 470–780` 蓝吊偏荧光塑料；[cam_waterline.jpg](reef/cam_waterline.jpg) `x 1765–2560, y 420–1110` 溢流盒与回水管零微纹理、像纯灰 CAD 塑料块。<br>**A7=1**：[cam_underwater_up.jpg](reef/cam_underwater_up.jpg) `x 2110–2300, y 170–350` 弯管硬切平灰水面、左侧素墙偏空；[cam_wood_root.jpg](reef/cam_wood_root.jpg) `x 1340–1580, y 250–560` 前玻璃反射栏杆虚影正好叠进拱洞暗处。 |
| **pond** | 0 | 0 | 0 | 1 | 0 | **未验** | 1 | **0** | **A4=1**：[cam_plant_macro.jpg](pond/cam_plant_macro.jpg) `x 130–480, y 950–1440` 与 [cam_hero.jpg](pond/cam_hero.jpg) `x 1950–2030, y 830–930` 侧玻璃内壁镜像细暗缝。<br>**A6**：未提供视频与闪烁数据，静帧不可判。<br>**A7=1**：[cam_underwater_up.jpg](pond/cam_underwater_up.jpg) `x 1050–1630, y 700–1150` 锦鲤景深偏糊、上方水面平灰、左玻璃外素墙偏空；[cam_waterline.jpg](pond/cam_waterline.jpg) 水面带偏平灰；[cam_hero.jpg](pond/cam_hero.jpg) `x 1300–1900, y 530–660` 三条金鱼花纹雷同。 |
| **garden** | **2** | 1 | 0 | **2** | 0 | **未验** | 1 | **2** | **A1=2（P0）**：[cam_cabinet.jpg](garden/cam_cabinet.jpg) `x 550–1850, y 400–1380`、[cam_hero.jpg](garden/cam_hero.jpg) `x 640–1920, y 1000–1360`、[cam_foot.jpg](garden/cam_foot.jpg) 四扇红木门板 1:1 克隆且单门左右镜像对称。<br>**A2=1**：[cam_bridge.jpg](garden/cam_bridge.jpg) `x 550–2050, y 400–1050` 石拱桥砖石轮廓偏笔直 CAD 块感；微距矮珍珠偏薄片。<br>**A4=2（P0）**：[cam_plant_macro.jpg](garden/cam_plant_macro.jpg) `x 580–830, y 720–850` 铁皇冠水平横走根茎整段悬空，`x 450–2300, y 750–1280` 陡坡泥土贴图剧烈竖向拉伸；[cam_substrate_cut.jpg](garden/cam_substrate_cut.jpg) `x 480–680, y 420–620` 与 `x 1620–1810, y 420–620` 桥脚平切直插白砂缺堆沙裙边。<br>**A6**：未提供视频与闪烁数据，静帧不可判。<br>**A7=1**：[cam_waterline.jpg](garden/cam_waterline.jpg) `x 1000–2100, y 950–1440` 五条金鱼花纹高度雷同、水面带偏平；[cam_underwater_up.jpg](garden/cam_underwater_up.jpg) 左素墙偏空、顶水面平灰。 |

---

### 三、专项核查结论

#### 1. 环绕视频与 A6 动态稳定性（1080p60，抽取连续 60 帧逐像素差分 + 100% 连续 4 帧目视）
- **[classic.mp4](video/classic.mp4)**（6987 kbps）：
  - **水面与底砂**：水面波纹连续平滑，无搓衣板亮带或周期跳回；前玻璃 3D 泥粒与白砂颗粒环绕中零雪花闪烁，白砂去趋势高阶残差 `std = 0.49/255`，未见侧灯 20 Hz 肉眼频闪。
  - **拖尾问题（A6 = 1）**：连续帧 100% 放大下，贴着高频牛毛毡草尖游过的白色鼠鱼（`x 720–950, y 600–650`）尾部可见约 15–25 px 的淡灰白 **TAA 运动拖尾**，部分高速小灯鱼在草丛前也略有软边。
- **[planted.mp4](video/planted.mp4)**（19466 kbps，近景满屏 `cam_wood_root` 环绕）：
  - **草尖与砂粒**：极其超出预期——100% 连续 4 帧逐像素比对（针叶草、矮珍珠草毯、红宫廷/绿茎草尖、白砂颗粒）**几乎零高频雪花闪烁**，码率高主要源于满屏近景水草运动与两条大号黑白条纹神仙鱼贴镜头游过（时域热图高亮几乎全部落在神仙鱼轨迹上）。
  - **拖尾与微瑕（A6 = 1）**：蓝色小鱼贴红草/绿草游过时（`x 1300–1420, y 420–530`）存在轻微 TAA 边缘软化；固定机位 `cam_wood_root-fixed-60/180` 因游鱼+密草摆动使原始二阶差分 P99 为 `27`（旧版 `25`），环绕补偿段已全部通过。
- **[reef.mp4](video/reef.mp4)**（5875 kbps）：
  - **三者中最稳（A6 = 0）**：连续 60 帧振荡像素（`>15 flips`）为 **`0.000%`**，白珊瑚砂、焦散摇曳、活石、造浪泵、软珊瑚微摆及鱼群全程顺滑，无可见闪烁或 TAA 拖尾。

#### 2. `classic` 景深开关对照（`-dof1` vs `-dof0`）
- **实测变化量**：[cam_plant_macro-dof1.jpg](classic/cam_plant_macro-dof1.jpg) vs `-dof0` 像素差 `>5` 占 `20.04%`（最大差 149）；[cam_wood_root-dof1.jpg](classic/cam_wood_root-dof1.jpg) vs `-dof0` 像素差 `>5` 占 `6.18%`（最大差 133）。
- **虚化与边缘漏色裁决**：**自然且材质友好，无明显边缘漏色**。主焦面沉木、青龙石微裂纹与中景叶脉保持 100% 锐利（差分图全黑），仅极前景底砂与远背景柔和散焦；得益于 [dof.js:36,45](C:/work/code/aquarium/desktop/src/dof.js#L36) 的九宫格最近深度取样与背景不向前景渗透逻辑，青龙石/前景叶边缘与远景交界处几乎零晕染漏色（仅在 8× 放大差分热图上隐约可见 16×16 `TILE` 分块边界，实图肉眼不可辨）。

#### 3. `reef` 的 `cam_coral_blue.jpg` 专项裁决
- **蓝光荧光像不像真的**：**主体荧光层次基本可信，但局部偏干平**。不是无脑常数自发光——脑珊瑚口杯、海扇水螅体、海葵触手尖及鹿角受光面的绿/橙/洋红荧光会随蓝光入射与遮蔽同步变暗；但大杯状珊瑚背光平滑外壁（`x 850–1250, y 1050–1300`）略显哑光荧光水粉感，两条蓝吊（`x 630–900, y 470–780`）过亮偏荧光塑料蓝。
- **拱洞死黑能否接受**：**不能接受（判 P0）**。`clauses.json` 虽只报告严格零值/极暗像素占 `0.25%`（3949 像素），但整图实测线性加权亮度 `lum < 2` 高达 **`10.12%`**、`lum < 5` 高达 **`17.32%`**；左侧拱洞及礁背区（`x 0–750, y 380–1050`）中位亮度仅 **`3.4/255`**，其中 `58.53%` 像素 `lum < 5`。下方白珊瑚砂被蓝光照得雪亮，按水体蓝光瑞利散射与白砂漫反射，拱洞内壁应透出柔和幽蓝层次而非黑洞吞噬活石边界与游经的蝶鱼（`x 520–680, y 560–760`）。

#### 4. 对照 Phase 0 复审第六节（10 项量产整改要求）核查

| 序号 | Phase 0 第六节要求 | 状态 | 实证 |
|---|---|---|---|
| 1 | 4K 性能余量薄、补景深实测与预算控制 | **已改（有余尾）** | 已接入材质友好景深 [dof.js](C:/work/code/aquarium/desktop/src/dof.js) 并开景深实测全 9 缸，本组 5 缸 4K 中位 `≤ 9.65 ms`、P95 `≤ 13.5 ms`；但侧灯仍每 3 帧更新（[lamps.js:35](C:/work/code/aquarium/desktop/src/lamps.js#L35)），且缺 RTX 4070 实测。 |
| 2 | 非扫描副水草薄片化、单值粗糙度与 `≥6` 变体 | **部分改** | [library.js:36-45](C:/work/code/aquarium/desktop/src/library.js#L36-L45) 已接入 9 种沉水叶扫描图集并在 [build/plants.js:55-58](C:/work/code/aquarium/desktop/src/build/plants.js#L55-L58) 加上 Thickness 透光与蜡质粗糙度；但 `pearl`、`montecarlo`、`rotala` 微距仍呈零厚度单面纸片，`crypt`（`weed_plant_02`）仍靠 `mirror:true` 凑数。 |
| 3 | 水下空路径 `z >= 1.0` 未叠水面波纹 | **已改** | [passes.wgsl.js:67,171](C:/work/code/aquarium/desktop/src/passes.wgsl.js#L67) 补齐 `waveN()`，实图左上反射木地板已恢复波纹；但顶面右侧仰视水面依然偏平灰。 |
| 4 | 无框超白玻璃切边与异形缸壳规范 | **部分改** | [shells/rimless.js](C:/work/code/aquarium/desktop/src/shells/rimless.js)、[shells/kit.js:45-49](C:/work/code/aquarium/desktop/src/shells/kit.js#L45-L49) 的无框超白玻璃青绿切边与 `zen.js` 穿榫木作极佳；但 `reef.js:62` 溢流盒/管件为单值灰塑料，`ming.js` 引入木纹克隆 P0。 |
| 5 | 珊瑚蓝光实测 + 编辑器实时更新联动 | **部分改** | 编辑器拖动/旋转/缩放/撤销/保存已实机验证（但挪石头后水草不自动避让）；珊瑚蓝光已实测，但拱洞死黑触发 P0。 |
| 6 | 植被穿小石与碎石摆拍感 | **部分改** | [build/plants.js:35,84](C:/work/code/aquarium/desktop/src/build/plants.js#L35) 已对 `pebbles` 避让，穿石明显减少；但 `classic` 白砂坡顶悬搭碎石**没改**，且 `garden` 新增铁皇冠根茎悬空。 |
| 7 | 出水物件局部弯月面爬升 + 右墙水波光偏弱 | **部分改（效果弱）** | [passes.wgsl.js:153-159,340](C:/work/code/aquarium/desktop/src/passes.wgsl.js#L153-L159) 已写爬升法线与 `waterGlint`，但 `cam_waterline` 与 `cam_oblique_45` 肉眼仍极弱、水面带偏平灰。 |
| 8 | 同种鱼花纹雷同 + 高速小鱼 TAA 软边 | **部分改** | 锦鲤 `koi`（[fish/skin.js:80-83](C:/work/code/aquarium/desktop/src/fish/skin.js#L80-L83)）已改好；但金鱼 `gold`（[fish/skin.js:57-58](C:/work/code/aquarium/desktop/src/fish/skin.js#L57-L58)）阈值 `0.57–0.62` 过高导致实图几乎无效，鼠鱼/灯鱼 TAA 拖尾仍在。 |
| 9 | HDRI 语境一致与中粗糙球地平线软化 | **部分改** | [passes.wgsl.js:134-135](C:/work/code/aquarium/desktop/src/passes.wgsl.js#L134-L135) 已按粗糙度放宽地平线过渡；但仍用旧 [brown_photostudio_02.hdr](C:/work/code/aquarium/desktop/public/assets/hdris/brown_photostudio_02.hdr) 未换居家 HDRI。 |
| 10 | 素墙构图单调与缺 IAPLC/ADA 实拍并排照 | **未改** | [room.js](C:/work/code/aquarium/desktop/src/room.js) 仍为统一素墙居中构图，Phase 3 仍缺实拍并排照。 |

---

### 四、问题清单（按 P0 / P1 / P2 分级）

#### P0（一票否决，必须修完复审）

1. **`garden` · 明式红木柜四扇门板 1:1 克隆且单门镜像对称**（A1 = 2）
   - **图名与坐标**：[garden/cam_cabinet.jpg](garden/cam_cabinet.jpg) `x 550–1850, y 400–1380`；[garden/cam_hero.jpg](garden/cam_hero.jpg) `x 640–1920, y 1000–1360`；[garden/cam_foot.jpg](garden/cam_foot.jpg)
   - **现象**：四扇落堂装板门上每扇门内部左右镜像出对称“猫头鹰眼”木节（单门镜像相关系数 `0.9535`），且四扇门贴图完全相同（门1与门2相关系数 `0.9514`），主视第一眼即暴露贴图重复。
   - **定位与改法**：源贴图 [wood_rosewood/alb.jpg](C:/work/code/aquarium/desktop/public/assets/textures/wood_rosewood/alb.jpg) 本身横向自带 6 组镜像重复单元，叠合 [shells/ming.js:25](C:/work/code/aquarium/desktop/src/shells/ming.js#L25) `size: 2.7` 与门宽 `1.134` 共振。建议替换非镜像的整幅实拍无周期红木板贴图，并在 [shells/ming.js:95](C:/work/code/aquarium/desktop/src/shells/ming.js#L95) `panel()` 为四扇门各自注入随机 UV 偏移（避免相邻门落入同一木纹区段）。

2. **`garden` · 陡坡铁皇冠整条根茎悬空 + 泥坡贴图剧烈竖向拉伸**（A4 = 2）
   - **图名与坐标**：[garden/cam_plant_macro.jpg](garden/cam_plant_macro.jpg) `x 580–830, y 720–850`（悬空横走根茎与 6 根悬空叶柄）、`x 450–2300, y 750–1280`（大面积竖向拉丝泥墙）。
   - **现象**：前景陡坡裸露竖直条纹状拉伸的 2D 底层泥土贴图，铁皇冠水平根茎从坡顶伸出直接悬空在坡面外，第一眼穿帮。
   - **定位与改法**：① [build/bed.js:60](C:/work/code/aquarium/desktop/src/build/bed.js#L60) 底床顶面仅用 `positionWorld.xz` 平面投影，在陡坡处改为按法线 `abs(N.y)` 混合三平面投影（或陡坡区加密 3D 泥粒覆盖并放缓 [scenes/garden.js:22](C:/work/code/aquarium/desktop/src/scenes/garden.js#L22) 坡度）；② [build/plants.js:47,59](C:/work/code/aquarium/desktop/src/build/plants.js#L47) 植株落位仅按中心点 `bedY(x,z)-0.02`，应对宽基座阔叶（如 `java`）检查基座包络四角高度并取最低值下沉或顺坡微倾。

3. **`reef` · 夜间蓝光机位拱洞大面积死黑，吞噬活石与游鱼**（A5 = 2，T6.1 未过）
   - **图名与坐标**：[reef/cam_coral_blue.jpg](reef/cam_coral_blue.jpg) `x 0–750, y 380–1050`（拱洞与左礁暗腔，`lum < 5` 占 58.5%，中位亮度 `3.4`；蝶鱼 `x 520–680, y 560–760` 半隐进黑洞）及 `x 1950–2300, y 750–1050`（右礁洞下）。
   - **现象**：下方珊瑚白砂被蓝光照得极亮，但上方拱洞内壁几乎跌成纯黑窟窿，缺乏水体蓝光瑞利散射与白砂反弹柔光。
   - **定位与改法**：[debug.js:45-46](C:/work/code/aquarium/desktop/src/debug.js#L45-L46) 蓝光模式 `lampCol=[0.025, 0.12, 1]` 且 `room` 压至 `6%`，同时 [gi.js:93](C:/work/code/aquarium/desktop/src/gi.js#L93) 体素注入未包含珊瑚荧光再发射，且活石 `coral_rock` 偏暖褐（B 通道低）导致蓝光二次反弹被衰减殆尽。建议：① 蓝光模式下适当抬高体素 GI 蓝通道/荧光注入能量与水体蓝雾微散射（[passes.wgsl.js:266,272](C:/work/code/aquarium/desktop/src/passes.wgsl.js#L266)），让亮蓝白砂真实向上反弹照亮拱洞内壁；② 适当压制蓝吊在蓝光下的蓝通道过曝反照率。

#### P1（应当在量产/复审时一并修复）

4. **`reef` · 溢流盒与回水管为纯灰单值 CAD 材质且直插水面零湿痕**（T2.3 / T4.1）
   - **图名与坐标**：[reef/cam_waterline.jpg](reef/cam_waterline.jpg) `x 1765–2560, y 420–1110`；[reef/cam_underwater_up.jpg](reef/cam_underwater_up.jpg) `x 2110–2300, y 170–350`。
   - **定位与改法**：[shells/reef.js:62](C:/work/code/aquarium/desktop/src/shells/reef.js#L62) `black/grey` 均为单常数 `albedo` 与固定 `rough: 0.46`（方差 = 0）。应接入细颗粒注塑/亚克力微粗糙度与法线贴图，并在水线上下叠加统一湿润变暗与轻微盐渍/弯月面高光。

5. **`planted` / `pond` / `reef` · 侧玻璃内壁镜像在底砂上切出笔直斜向暗沟**（A4）
   - **图名与坐标**：[planted/cam_plant_macro.jpg](planted/cam_plant_macro.jpg) `x 0–270, y 650–1360`、[planted/cam_hero.jpg](planted/cam_hero.jpg) `x 560–615, y 840–930`、[reef/cam_isle.jpg](reef/cam_isle.jpg) `x 2110–2560, y 880–1340`、[pond/cam_plant_macro.jpg](pond/cam_plant_macro.jpg) `x 130–480, y 950–1440`。
   - **定位与改法**：[build/bed.js:43,106-109](C:/work/code/aquarium/desktop/src/build/bed.js#L43) 贴侧玻璃处 `sink` 虽减至 `0.006`，但内壁全反射把微倾角翻倍并镜像成对称双排泥粒/细缝。建议取消侧玻璃边界的向下压沉（让顶面网格水平直抵侧玻璃，并用更高密贴壁半埋颗粒消除反射对称轴暗缝）。

6. **`classic` / `pond` / `garden` · 金鱼（`gold`）花纹高度雷同**（Phase 0 #8 未生效）
   - **图名与坐标**：[classic/cam_hero.jpg](classic/cam_hero.jpg) `x 1020–1500, y 540–890`；[pond/cam_hero.jpg](pond/cam_hero.jpg) `x 1300–1900, y 530–660`；[garden/cam_waterline.jpg](garden/cam_waterline.jpg) `x 1000–2100, y 950–1440`。
   - **定位与改法**：[fish/skin.js:57](C:/work/code/aquarium/desktop/src/fish/skin.js#L57) `smoothstep(0.57, 0.62, noise3(...))` 阈值高于 `noise3` 常见均值区间，导致 `k` 几乎全 0、未能有效翻斑。参照同文件 `koiMesh`（[fish/skin.js:81-83](C:/work/code/aquarium/desktop/src/fish/skin.js#L81-L83)）把阈值降至 `0.48–0.53` 并允许白区染红与红区翻白双向变化。

7. **`classic` / `planted` · 游鱼贴高频草丛游过时存在轻度 TAA 运动拖尾**（A6）
   - **图名与坐标**：[classic.mp4](video/classic.mp4) `x 720–950, y 600–650`（白鼠鱼贴牛毛毡）；[planted.mp4](video/planted.mp4) `x 1300–1420, y 420–530`（小鱼贴红绿草）。
   - **定位与改法**：检查 [fish/skin.js:64](C:/work/code/aquarium/desktop/src/fish/skin.js#L64) `prevPosition` 与 [passes.wgsl.js:357](C:/work/code/aquarium/desktop/src/passes.wgsl.js#L357) `taaFn` 的速度缓冲/邻域裁切，对高速前景鱼体与高频水草交界处的运动矢量做更严格的速度膨胀或降低历史权重。

8. **`reef` · 海葵触手低模折角、`favites` 底边光滑裙边、粉色 `pocillopora` 根部悬空三成**（A2 / A4）
   - **图名与坐标**：[reef/cam_plant_macro.jpg](reef/cam_plant_macro.jpg) `x 880–1790, y 270–800`；[reef/cam_wood_root.jpg](reef/cam_wood_root.jpg) `x 550–800, y 1220–1280`。
   - **定位与改法**：平滑细分海葵触手网格并增强肉质 SSS 透光；在 [scenes/reef.js:51,55](C:/work/code/aquarium/desktop/src/scenes/reef.js#L51) 加深 `favites` 与右悬台 `pocillopora_damicornis` 的 `sink` 或微调倾角贴合斜面。

9. **`classic` · 白砂坡顶多边形碎石仅底尖触坡悬搭**（Phase 0 #6 未改，A4）
   - **图名与坐标**：[classic/cam_substrate_cut.jpg](classic/cam_substrate_cut.jpg) `x 835–950, y 450–540`；[classic/cam_wood_root-dof1.jpg](classic/cam_wood_root-dof1.jpg) `x 1780–1880, y 1050–1130`。
   - **定位与改法**：在 [build/hardscape.js](C:/work/code/aquarium/desktop/src/build/hardscape.js) 对 `pebbles` 散落碎石按局部地形坡度增加自适应埋深，避免尖底多边形卡在砂包顶上。

10. **全五缸共性 · `cam_waterline` 水面带偏平灰 & `cam_underwater_up` 右上水面偏平/左侧素墙偏空**（A7 / T4.1）
    - **图名与坐标**：各缸 `cam_waterline.jpg`（水面带）与 `cam_underwater_up.jpg`（右上方水面及左玻璃外）。
    - **定位与改法**：在 [passes.wgsl.js:340,350-351](C:/work/code/aquarium/desktop/src/passes.wgsl.js#L340) 增强跨水线物件近距弯月面法线翘起半径与高光对比度，并在 [passes.wgsl.js:171,175](C:/work/code/aquarium/desktop/src/passes.wgsl.js#L171) 适当提高仰视水面波纹斜率权重（`WAVE_SEEN`），打破平灰平板感。

11. **`planted` · `cam_canopy_top` 顶缘贯通直白线 & 微距矮珍珠/圆叶草单面纸片感**（A2 / A4）
    - **图名与坐标**：[planted/cam_canopy_top.jpg](planted/cam_canopy_top.jpg) `x 0–2560, y 75–80`；[planted/cam_plant_macro.jpg](planted/cam_plant_macro.jpg) `x 0–2560, y 1050–1440`。
    - **定位与改法**：排查背膜顶边/水面弯月面高光在俯视角下形成的锐利直白线；后续对高频特写的前景 `plant_montecarlo` 与 `plant_pearl` 补叶面微卷曲顶点与法线厚度梯度。

12. **`garden` · 石拱桥脚平切直插白砂 & 拱桥略显 CAD 硬棱**（A2 / A4）
    - **图名与坐标**：[garden/cam_substrate_cut.jpg](garden/cam_substrate_cut.jpg) `x 480–680, y 420–620`、`x 1620–1810, y 420–620`；[garden/cam_bridge.jpg](garden/cam_bridge.jpg) `x 550–2050, y 400–1050`。
    - **定位与改法**：在 [scenes/garden.js:37](C:/work/code/aquarium/desktop/src/scenes/garden.js#L37) 略增拱桥 `sink`，并在桥脚周边加微地形堆沙裙边或零散碎石/矮苔遮过渡。

#### P2（可放后续打磨）

13. **`pond` / `garden` · 锦鲤 100% 极近景略偏光滑、石庭/园林无外露台面导致 T1.2 自动脚本判未过**（`pond`、`garden` 墙与影调光比均已达标，属量法边界）。
14. **室内素墙单调 + 旧工业摄影棚 HDRI（[brown_photostudio_02.hdr](C:/work/code/aquarium/desktop/public/assets/hdris/brown_photostudio_02.hdr)）未更换居家实拍 HDRI**，导致 `reef/cam_wood_root.jpg` 拱洞暗部前玻璃反射出栏杆灰影（`x 1340–1580, y 250–560`）。
15. **`garden` · 构图细节**：红丁香大半被太湖石主峰遮挡，且实施方自报同一条金鱼在太湖石大孔偶发停顿 > 1.5s。

---

### 五、静帧和视频判断不了的项目（单列）

1. **`pond` 与 `garden` 的 A6 全部动态表现**：无环绕视频且未跑 `flicker.json`，无法判断两缸水波、底砂、锦鲤/金鱼游动与太湖石孔穿行时的实时流畅度、卡顿或 TAA 拖尾。
2. **五缸中任意缸的实时交互与编辑联动（3.4 节红线）**：仅见 `classic` 静帧编辑器截图，且实施方声明“编辑时水草不会给挪过来的石头让位”；其余四缸拖动/旋转/缩放/撤销后 GI、碰撞与湿痕同步均无法从当前素材核实。
3. **跨水线动态升降与材质湿润实时贴合（T4.1 动态回归）**：静帧与环绕视频均为固定水位，无法检验拖动跨水线木石或升降水位时湿带是否同步贴合（误差 `≤ 2 mm`）。
4. **鱼群穿行强光柱与背阴阴影的完整明暗过渡（T6.3）及全视角近壁折射无双影（T5.2 连续动态）**：3 段视频均为固定中远景/近景 10 秒环绕，未覆盖贴近缸角玻璃游动或鱼穿强光柱特写，且无法验证 `capsule.js` 排除的胸腹鳍/背尾鳍是否视觉穿石。
5. **全系校准球能量守恒验证（T1.1 / T6.1）与 IAPLC/ADA 实拍并排对照（3.2 节）**：Phase 3 未重出校准球与通道剥离四联图，也未提供实拍并排照。
6. **硬性硬件与运行环境项（3.4 节）**：RTX 4070 同级显卡 4K@60 FPS 实测（当前仅测更高档 RTX 5070 Ti）、多缸连续切换加载流畅度、以及默认开启 Chromium 沙箱下桌面壳的真实启动验证。
