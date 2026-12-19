# F2.1 体宽依据与复验

2026-12-19。按用户确定的顺序，先看量点和体长口径相符的同种实测。找不到时，保留同种图像估计和相近种文献参照，逐种注明来源，**待核验**。这类数据不计作通过。AI 补绘仅取色，不再量宽。原 5% 阈值、轮廓重合度和正面、俯视参照要求均保留。

成品用躯干三角网格的左右跨度，排除眼和鳍，默认取最宽处。SL 是吻端到尾基，TL 是吻端到尾尖。按 TL 比对时，用成品 GLTF 中的 SL/TL 乘以宽度/SL。判定用未舍入的数。下表只报这一项，不能代替整鱼签收。

## 同种实测与实拍

[FishShapes v1 数据集](https://doi.org/10.5061/dryad.vt4b8gtvf)的[标本表](https://zenodo.org/records/6642650)中，每一条都用同一行的 Max_fish_width 除以 Standard_length，单位均为 mm。表头算第 1 行。范围只描述表内样本。当量测可直接比较时，沿用既有的样本两端各 5% 相对容差。

| 鱼种 | CSV 行 | 样本宽度 / SL | 成品宽度 / SL |
|---|---:|---:|---:|
| 珍珠马甲 | 16035–16036 | 0.13979–0.14621 | 0.14366 |
| 神仙鱼 | 13333–13335 | 0.16236–0.17107 | 0.16769 |
| 唐鱼 | 15611–15613 | 0.11600–0.17563 | 0.13642 |
| 公子小丑 | 706–708 | 0.21171–0.23010 | 0.22073 |
| 蓝绿光鳃雀鲷 | 3451–3453 | 0.15765–0.17143 | 0.16324 |
| 黄金吊 | 16469–16473 | 0.14980–0.18103 | 0.16449 |
| 蓝吊 | 11479–11481 | 0.13876–0.16851 | 0.14858 |
| 马夫鱼 | 7397–7399 | 0.14702–0.15486 | 0.15532 |
| 青麒麟 | 15387–15389 | 0.28385–0.31068 | 0.30509 |

神仙鱼有三条量度记录，[馆方登记](https://www.gbif.org/occurrence/1318600301)为两尾，不推定记录互相独立。唐鱼最大比值来自[产地未知的水族标本](https://api.gbif.org/v1/occurrence/1321838948/verbatim)。马夫鱼略高于样本最大值，落在原容差内。

熊猫鼠的[原始描述第 186 页](https://repository.naturalis.nl/pub/504807/BEAU1971018239001.pdf#page=4)定在胸鳍棘起点。正模使用原数 13.0/41.9，副模只有 1/3.5 至 1/3.4。按成品胸鳍根的轴向位置截切躯干三角面，实测 0.30308，在 0.28571–0.31026 内。将截面移到原照胸鳍基部前缘至后缘附近（x=980–1100），结果仍在范围内。另存最大宽 0.30441 供查证。

锦鲤取[红白实物俯拍](https://commons.wikimedia.org/wiki/File:Kohaku_nishikigoi_Konishi_Koi_Farm_Martin_Kammerer_ID7185-.jpg)的横截面，参照 0.266、成品 0.269。正面用鲤扫描校对，金属高光、花色与鳍的姿势另审。样板和首批的实拍与扫描口径不变。雌剑尾、雌鳑鲏沿用雄鱼扫描派生，不能视为有雌鱼独立扫描。

## 四项待核验

三角灯、红鼻剪刀和苏门答腊吸盘虾虎缺同种最大宽的可比实测。前两种按原树从目标种逐级上溯，列出首个与 FishShapes 有交集的分支里的全部可用种。虾虎列出所有同属记录。相近种之间不拼接极差，不根据成品宽度筛选种类。

| 目标种 | 相近种暂定参照 | CSV 行 | 各种实测宽度 / SL |
|---|---|---:|---:|
| 三角灯 | Rasbora caudimaculata | 13473–13475 | 0.12666–0.14263 |
| | R. elegans | 13488–13490 | 0.13515–0.14269 |
| | R. meinkeni | 13499–13501 | 0.11401–0.13576 |
| | R. tawarensis | 13502–13504 | 0.09941–0.11175 |
| 红鼻剪刀 | Brittanichthys axelrodi | 2132–2134 | 0.12683–0.15135 |
| | Paracheirodon axelrodi | 11497–11499 | 0.14184–0.16388 |
| | P. innesi | 11500–11502 | 0.14291–0.17325 |
| 吸盘虾虎 | Stiphodon rutilaureus | 15201–15203 | 0.14315–0.17716 |
| | S. elegans | 15198–15200 | 0.13754–0.16583 |

- **三角灯**成品 0.14397 SL。[Tan 2020 表 2](https://lkcnhm.nus.edu.sg/wp-content/uploads/sites/11/app/uploads/2020/01/RBZ-2020-0058.pdf#page=10)列的是头宽与头长，不能把两列独立端点的乘积解释成最大体宽。按[鱼类系统树](https://fishtreeoflife.org/downloads/taxonomy/family/Cyprinidae.tre)筛得上表四种，只有 R. meinkeni 的 25.7–33.36 mm 覆盖项目的 28 mm。成品比它最宽的一个样本高约 6%，应继续查同种数据。
- **红鼻剪刀**成品 0.14062 SL，折合 0.1068 TL。[同种影片 S1](https://doi.org/10.6084/m9.figshare.4009728.v1)、[S2](https://doi.org/10.6084/m9.figshare.4009737.v1)量吻后 14.5%–60% TL，避开眼与胸鳍。四组各取四帧中位数，跨度 0.09841–0.11375 TL。影片个体可能重复。相近种按 [Melo 等 2024 图 5](https://www.nearlab.org/uploads/1/3/3/7/133700440/186_melo_et_al2024charcidae.pdf#page=18)筛选，两种 Paracheirodon 的记录均含水族饲养个体。
- **苏门答腊吸盘虾虎**成品 0.17499 SL。按[雄鱼背面标本图 2a](https://doi.org/10.5281/zenodo.5352890)量头后缘宽 424 px、背前长 819 px，与[表 1 雄鱼的背前长比例](https://doi.org/10.5281/zenodo.5352886)组合后估为 0.16722–0.18171 SL。第一背鳍处的局部宽不能替代头部最大宽。同属两种都小于本项目标称 40 mm。S. elegans 有两条产地与现行分布存疑。S. rutilaureus 的[馆藏备注](https://api.gbif.org/v1/occurrence/1318808411/verbatim)为 14 雌、1 幼，最大 27.4 mm，表内末行却为 28.86 mm。三行都保留，均不作本种雄鱼签收依据。
- **琉金**成品 0.45630 SL。爱知县水产试验场[表 1](https://www.pref.aichi.jp/uploaded/attachment/51576.pdf#page=10)琉金组 33 尾，平均体幅 20.1 mm、体长 54.1 mm、体高 32.7 mm。前两项均值之比为 0.37153。另按[图 3](https://www.pref.aichi.jp/uploaded/life/174739_342839_misc.pdf#page=10)与[授权侧照](https://commons.wikimedia.org/wiki/File:OrangeWhite_Ryukin.jpg)镜像坐标，在 x=1164 量得体高 1840−373.055，体长 1887−115，得回归预测值 0.615 × 0.82785 − 0.036 = 0.47313。两份资料通过公开索引的原文与表格核对，量点、体长端点和短尾分组尚不明确。均值比与预测点不能拼成范围。[行业分级表](https://m.bzxz.net/files/img/20240611/20240611043635280.jpg)只作造型参照，六尾有四尾 SL 低于 6 cm。

## 复查

在仓库根目录运行以下命令，需已备好原片、烘焙中间件与模型。

```powershell
python -B -X utf8 -m unittest desktop.tools.test_tools.Width
python -B -X utf8 desktop/scripts/fish/measure.py panda harlequin rummy stiphodon gold
```

结果写入各自的 `.tmp/fish/<id>/measure.json`。检查 F2.1 体宽行，熊猫鼠使用指定截面，另四项的 `ok` 均为 `null`。对应[量具](../../desktop/scripts/fish/measure.py)、[配置](../../desktop/scripts/fish/species/)和[来源](../../desktop/scripts/fish/sources.json)。原 CSV 的 SHA-256 为 `7447fdc92c5fd5c9ecf1d9713bbd4207d2de7ab4b2ea0e320871041da8e34264`，只记录结果，不随工程分发原表。
