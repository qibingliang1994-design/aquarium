# 珊瑚与活石资产

`public/assets/models/coral_*` 的来源清单与重建脚本，格式遵守 [CONTRACTS.md](../../CONTRACTS.md)。原件与产物都不入 Git。

```bash
node scripts/corals/build.mjs                 # 从零重建全部（下载约 133 MB；需要 Blender 5.x、Python + numpy + Pillow）
node scripts/corals/build.mjs coral_favites   # 只建一件
node scripts/corals/build.mjs --keep          # 保留中间量，之后改配色只跑 compose.py
node scripts/corals/fetch.mjs --license       # 向 Smithsonian Open Access 重新核对每件的 CC0 字段
python -X utf8 scripts/corals/audit.py        # 静态审计
```

## 流程

| 步骤 | 文件 | 内容 |
| --- | --- | --- |
| 清单 | `manifest.json` | 标本、授权字段、链接、md5、摆正角度、底座切面、杯径与枝粗、面数 |
| 配色 | `styles.json` | 每种的活体色与荧光发射色 |
| 下载 | `fetch.mjs` | 没有 CC0 字段的拒绝下载，md5 不符即失败 |
| 加工 | `prep.py` `polyps.py` | 摆正、切底座、减面、重排 UV，生成水螅体，烘焙中间量，导出中模与 lod |
| 建模 | `soft.py` | 没有扫描的两件：海葵（随机游走触手；中模直接用 14 边扫掠管、按曲率分环，不从体素网格减面，轮廓没有折角）、皮革珊瑚（差异生长褶皱） |
| 合成 | `compose.py` `maps.py` | 中间量 → 五张贴图 |
| 审片 | `review.py` `sheet.py` `views.json` | 中性光正面、近景、蓝光荧光示意，拼总览 |

法线来源：史密森尼的 `150k-4096-high.glb` 自带从全分辨率扫描烘出的 4K 切线法线，本流程把它与 15 万面几何一起作为高模，再烘到中模。下载过一件全分辨率包（570 万面）对照，毫米级杯口在原件里同样是糊的，所以没有改用 6 GB 的原包。

## 贴图

| 文件 | 内容 |
| --- | --- |
| `alb.jpg` | 活体反照率，sRGB |
| `nor.jpg` | 切线法线，OpenGL，4:4:4 |
| `orm.jpg` | R = AO，G = 粗糙度，B = 肉质厚度（珊瑚，1 厚 0 薄）或 cavity（活石，凹 0 凸 1） |
| `hgt.jpg` | 微孔与杯尺度高度，0.5 为平均面 |
| `flu.jpg` | **荧光发射色 × 强度，按 sRGB 编码存，读成 sRGB 纹理后即为线性值** |

`flu` 的用法：`发光 = flu × 该点受到的蓝光激发照度（约 400–480 nm，含 AO 与阴影）× 增益`。激发照度取自灯光的蓝通道，没有蓝光就没有荧光，白光下不单独加。它不是自发光贴图，不能无条件叠加。

`role: "coral"` 表示 B 通道是肉质厚度，`role: "rock"` 表示 B 通道是 cavity。

## 资产与种植

全部 Y 轴朝上，底面 y = 0，根部足迹居中在原点，+Z 为审片正面。单位米，入场景时再除以 0.26。缩放是相对标本原尺寸的倍数，缸内高 0.48 m、进深 0.45 m。「埋入」是为盖住切口和断面，沿生长方向往石面里压的深度，按原尺寸计。

| 资产 | 标本（现行名） | 宽 × 高 × 深 cm | 面数 | 缩放 | 埋入 cm | 放哪里 |
| --- | --- | --- | --- | --- | --- | --- |
| `coral_acropora_humilis` | Acropora humilis | 10 × 9 × 9 | 60000 | 1.0–1.5 | 1.0 | 石顶中高位，可倾 0–20° |
| `coral_acropora_cervicornis` | Acropora cervicornis | 14 × 9 × 12 | 60000 | 1.0–1.4 | 1.5 | 中位石台；有断枝的 +X 侧朝后 |
| `coral_acropora_valenciennesi` | Acropora valenciennesi | 6 × 13 × 10 | 40000 | 1.2–1.8 | 1.0 | 最高点，枝朝外侧，2–3 株不同朝向成丛 |
| `coral_acropora_retusa` | Acropora retusa | 11 × 9 × 10 | 60000 | 0.9–1.3 | 1.0 | 石肩，四面都能看 |
| `coral_acropora_table` | Acropora nasuta | 33 × 22 × 28 | 60998 | 0.5–0.7 | 4.0 | 石壁中上部悬挑，柄插石缝，台面微倾向前 5° |
| `coral_pocillopora_damicornis` | Pocillopora damicornis | 11 × 8 × 13 | 60000 | 0.8–1.2 | 1.0 | 低中位石面 |
| `coral_pocillopora_grandis` | Pocillopora grandis | 25 × 21 × 25 | 55000 | 0.5–0.7 | 2.5 | 主石顶，视觉重心；底部尖，必须埋 |
| `coral_pavona_cactus` | Pavona cactus | 15 × 12 × 9 | 55000 | 0.9–1.3 | 3.5 | 石缝；底部只有一侧固着，要埋深 |
| `coral_turbinaria` | Turbinaria brassica | 56 × 48 × 42 | 45000 | 0.25–0.38 | 2.0 | 低位背阴侧，漏斗口朝前上 |
| `coral_goniastrea` | Goniastrea favulus | 8 × 6 × 8 | 40000 | 1.2–2.0 | 0.6 | 石面低位或砂床交界，可按石面法线贴 |
| `coral_favites` | Goniastrea pectinata | 10 × 6 × 10 | 40000 | 1.0–1.8 | 0.8 | 同上，前景近看件 |
| `coral_lobophyllia` | Mussa cactus（Lobophyllia 类） | 21 × 11 × 18 | 54998 | 0.5–0.8 | 1.5 | 砂面或低位石台 |
| `coral_seafan` | Thesea rubra | 11 × 11 × 2 | 28000 | 1.5–2.4 | 0.6 | 侧壁，扇面垂直水流（面向前玻璃） |
| `coral_anemone` | 自建（Entacmaea 形态） | 16 × 9 × 14 | 60212 | 0.8–1.2 | 2.0 | 石缝，体柱藏进缝里只露触手；小丑鱼的落点 |
| `coral_leather` | 自建（Sarcophyton 形态） | 11 × 6 × 10 | 56969 | 1.2–1.8 | 0.8 | 中低位石台 |
| `coral_rock_1` | Leptastrea purpurea 死礁块 | 20 × 10 × 14 | 58000 | 1.3–2.2 | 1.0 | 主石，多孔、有穿洞，可绕 Y 旋转复用 |
| `coral_rock_2` | Porites lobata 死礁块 | 17 × 19 × 10 | 58000 | 1.2–1.8 | 2.5 | 立石，底面斜，靠砂埋平 |
| `coral_rock_3` | Goniopora muscosa 死礁块 | 10 × 8 × 12 | 58000 | 1.5–2.5 | 1.0 | 片状悬石、平台，搭在主石上承载珊瑚 |

海葵与皮革珊瑚可以随水流摆动：按离根部的高度加权位移即可，其余为硬骨骼，不该动（海扇只有整体很小的弹性摆动）。

## 已知不足

- 毫米级杯口在原件里糊掉了，分枝类、花椰类、叶片类、海扇的水螅体是按扫描突起落位后合成的，不是扫描。只存在于贴图，轮廓线上没有（海扇、皮革珊瑚另加了真实几何绒毛）。
- 6 万面分到 `coral_acropora_retusa`、`coral_acropora_table`、`coral_pocillopora_damicornis` 的密枝上不够细：镜头到物体 10 cm 左右时枝梢能看出三角形棱角，30 cm 以外看不出来。
- `coral_lobophyllia` 仍偏骨骼感，隔片太清楚，缺活体那层饱满的肉。
- `coral_leather` 的几何绒毛在 10 cm 近景下是简化的八角星。
- `coral_acropora_cervicornis` 有几处断枝，按生长端上了浅色。
- 活石的珊瑚藻与藻膜是按扫描色斑和朝向铺的颜色，没有藻的绒毛几何。
