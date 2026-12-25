# tex/ — 照片级 PBR 贴图

来源：[SkentSun/aquarium-editor](https://github.com/SkentSun/aquarium-editor)（MIT License，见仓库根目录 LICENSE）。
本项目为 MIT 授权的水景造景工具，以下贴图按原样拷贝、未经修改。

| 文件 | 内容 | 用途（本项目） |
|---|---|---|
| `r_seiryu(.webp/_n.webp)` | 青龙石灰蓝底白筋，1024²，albedo+法线 | 造景「青龙石」立石 |
| `r_lava(.webp/_n.webp)` | 火山岩多孔红褐，1024²，albedo+法线 | 造景「活石」海水礁岩 |
| `r_ryuoh(.webp/_n.webp)` | 龙王石灰质孔石，1024²，albedo+法线 | 造景「太湖石」 |
| `w_drift(.webp/_n.webp)` | 漂木木纹，1024²，albedo+法线 | 全部沉木（拱 / 红沉木枝 / 灰沉木枝）的木质，按几何 UV 采样（`injectUvTex`），木纹顺着枝条走 |
| `s_oiso(.webp/_n.webp)` | 大磯沙混合砾石，1024²，albedo+法线 | 缸底沙面（pond/stream 主题） |
| `s_aquasoil(.webp/_n.webp)` | 水草泥深褐圆粒，1024²，albedo+法线 | 缸底沙面（fresh/river 主题） |
| `s_white(.webp/_n.webp)` | 白沙细砾，1024²，albedo+法线 | 缸底沙面（reef/garden 主题） |

`_n` 后缀为切线空间法线贴图（线性色彩空间）；其余为 albedo（sRGB）。三平面映射按世界/物件坐标采样，无需 UV；沉木例外，几何自带 UV（u 绕枝一周、v 沿弧长）。

## 岸边景物（Poly Haven，CC0）

以下三组与上面的 MIT 贴图分开。来源 [Poly Haven](https://polyhaven.com)（CC0），取 1K JPG 后用 ffmpeg 转成 1024² WebP（质量 76），没有其它修改。树皮和地衣走三平面（`injectSurfaceTex`）；岸草只用 albedo 的 UV，法线文件仍随对子一起放着。

| 文件 | Poly Haven | 用途 |
|---|---|---|
| `b_pine(.webp/_n.webp)` | [pine_bark](https://polyhaven.com/a/pine_bark) diff + nor_gl | 松与秋枫的树皮 |
| `g_leaf(.webp/_n.webp)` | [leafy_grass](https://polyhaven.com/a/leafy_grass) diff + nor_gl | 岸草叶片 |
| `r_lichen(.webp/_n.webp)` | [lichen_rock](https://polyhaven.com/a/lichen_rock) diff + nor_gl | 石灯笼 |

下载原件示例：`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/pine_bark/pine_bark_diff_1k.jpg`（法线把 `diff` 换成 `nor_gl`）。

## 硬景与苔藓（Poly Haven / ambientCG，CC0）

1K JPG 原件用 PIL 缩放到 1024² 后存 WebP（质量 76），没有其它修改。除 `b_log` 外都走三平面（`injectSurfaceTex`）。

| 文件 | 来源 | 用途 |
|---|---|---|
| `r_pale(.webp/_n.webp)` | Poly Haven [marble_cliff_04](https://polyhaven.com/a/marble_cliff_04) diff + nor_gl | 苔石（`mossRock`）的浅灰层状岩 |
| `r_dark(.webp/_n.webp)` | Poly Haven [dark_rock_02](https://polyhaven.com/a/dark_rock_02) diff + nor_gl | 圆石（河石，`rock`） |
| `b_log(.webp/_n.webp)` | Poly Haven [bark_brown_02](https://polyhaven.com/a/bark_brown_02) diff + nor_gl | 沉木上成片的残留树皮（按顶点属性 `aBark` 与 `w_drift` 混合，UV × 2；目前只有灰沉木枝 `logWood` 有少量树皮片） |
| `m_moss(.webp/_n.webp)` | ambientCG [Moss002](https://ambientcg.com/view?id=Moss002) Color + NormalGL | 苔石上的苔藓绒团（世界坐标采样） |

## 2K 超分与 RNM 法线增强（2026-12-15）

全部 14 套贴图（含 `_n.webp` 法线）已通过 Nano Banana 3 与 `scripts/upgrade-tex-hd.py` 升级至 2048²（WebP 质量 74 / 72）：保持与原图一致的 R/G/B 均值与标准差（锁定 `uTexGain` 亮度标定），经半周期平移余弦无缝融合并通过 `seam_ratio` 校验，同时将原 1K 宏观法线与 2K 微观斜率按 OpenGL `nor_gl` 约定通过 RNM（Reoriented Normal Mapping）融合重建。

## 首访小样（`public/samples/tex/`）

每对贴图另有一份 192² 小样，首次打开时先用，原图下完就换掉。小样是本目录文件的缩小版，授权随原件。换了这里任何一张图，都要重跑 `node scripts/samples/build.mjs`，否则 `tests/samples.test.js` 会失败。
