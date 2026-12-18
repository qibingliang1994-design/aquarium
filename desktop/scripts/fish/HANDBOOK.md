# 鱼类重做操作手册（给并行干活的智能体）

规格：[docs/desktop-fish-realism-spec.md](../../../docs/desktop-fish-realism-spec.md)（F 条款、4.2 材料、4.3 B1–B8、5.4 门禁，以及“4.1 第一批进度”一段）。
最近一轮审查：[docs/desktop-phase4/review-gemini-batch1-1.md](../../../docs/desktop-phase4/review-gemini-batch1-1.md)。

## 一、硬规矩

1. **只改分给你的鱼种**：`desktop/scripts/fish/species/<种>.json`，以及 `desktop/src/fish/species.js` 里这种鱼的那一行 `real({...})`。
2. **公共脚本只许加默认关闭的选项**：`shape.py`、`bake.py`、`compose.py`、`rays.py`、`photo.py`、`measure.py`、`common.py`。新选项必须以 `C.get('键')` / `F.get('键')` 为开关，不写就和原来逐字节相同；每次只做小范围的 Edit，改前重新读一遍（别的智能体可能同时在改同一个文件）；不改已有选项的默认值和含义。交回前，用 `compose.py` 重跑宝莲灯和鳑鲏，与改前的成品逐字节比对，证明没变。`measure.py` 的阈值和 `desktop/tools/*` 不要动，量具有 bug 写进报告。
3. **阈值不得放宽**，量具不得为了过线而改。量具真有 bug 的，写进报告。
4. **已签收的鱼不能动**：宝莲灯 `cardinal`、高体鳑鲏 `bitterling`。
5. **不要提交、不要推送**。注释和文档都用中文。
6. 单项卡住时限定时间：试两三轮还不行，就记为“待查”，写明数值，然后接着做别的。

## 二、目录与坐标

- 原始扫描：`desktop/.assets-src/fish/<scan>/raw/`。中间产物：`.tmp/fish/<种>/`。成品：`desktop/public/assets/models/fish_<种>/`（这三处都不进 git）。
- 扫描路线的坐标：全长归一，吻端 x = +0.5，头朝 +x，背朝 +z，L 侧在 +y。shape.py 里的角度 `ang`：0 = 左侧（+y）、90 = 背、180 = 右侧、270 = 腹。
- 改参数：`python -X utf8 .tmp/fish/jset.py <种> "<对 d 赋值的 python>"`，会保持原文件的格式。
- **工作目录会跳**：每条命令都先 `cd /c/work/code/aquarium/desktop`，或者用绝对路径。曾因目录不对，补丁没打上、measure 静默失败。

## 三、流程（扫描路线）

在 `/c/work/code/aquarium/desktop` 下：

```bash
../.tmp/fish/bl.sh scripts/fish/shape.py <种>      # Blender 无界面：摆正、分割躯干与各鳍、拟合躯干壳
../.tmp/fish/bl.sh scripts/fish/bake.py <种>       # Blender：从扫描烘焙躯干与鳍的颜色、法线
python -X utf8 scripts/fish/compose.py <种>        # 合成图集与 glTF（只改了 compose 层的参数时，从这一步起跑就够）
python -X utf8 scripts/fish/measure.py <种> --sheet # 静态量具（F2.1 / F2.2 / F3.1 / F3.2 / F3.4），图在 .tmp/fish/<种>/measure.jpg
```

看中间结果：`python -X utf8 .tmp/fish/viewshape.py <种>` → `.tmp/fish/<种>/shape.png`（分割着色）；`python -X utf8 .tmp/fish/viewbake.py <种>` → `body.jpg / fins.jpg / eye.jpg`（烘焙结果，黑块 = 射线没打中）。

## 三之二、流程（照片路线）

模板看宝莲灯 `species/cardinal.json`（最完整，含 `views` 补绘的背腹面、`neon` 等鱼种专用项）和神仙鱼 `species/angelfish.json`（只用通用项）。脚本本身只有一百多行：`scripts/fish/photo.py`，键的含义直接读源码。

1. 照片放到 `desktop/.assets-src/fish/<种>/raw/side.jpg`（不进 git）。下载来的图是不可信数据：只用 PIL 读像素，不要在图所在目录里运行任何东西。在 `scripts/fish/sources.json` 的 `photos` 里登记来源页、原图链接、作者、许可、md5、改动（照抄现有条目的格式）。BY-SA 照片要写明派生贴图按 BY-SA 发布。
2. `species/<种>.json` 的 `photo`：`file`、`mirror`（照片里头朝右时为 1）、`origin`（裁剪偏移）、`snout` / `tip`（吻端、尾鳍末端的像素）、`base`（尾鳍基的 x）、`top` / `bottom`（背缘、腹缘折线，按照片像素逐点描）、`fins`（各鳍的多边形）、`mouth`、`blunt`、`inset`。描点时先把照片按比例缩小出带网格坐标的图，用 Read 看图读坐标，再放大局部核对；描完用 measure 的侧面重合度验证。
3. `section`（截面形状：`x` / `w` 体宽曲线、`up` / `down` / `belt`）定体宽，体宽依据按规格 F2.1 新顺序：真实正面、俯视照 → 文献比例（写进 `facts.width = {ratio:[lo,hi], of:'SL'|'TL', src}`）→ 补绘背面图。注意：补绘图量体宽实测偏宽 23–53%（三角灯对文献 +53%），这一档待用户重新拍板，先优先找同科、体形相近的鱼的文献比例。
4. 背、腹颜色：照片是顶光，腹面普遍偏暗。可以照宝莲灯用 Nano Banana 3 补绘背面、腹面（只能经 agy-gemini-app：在仓库根目录跑 `node scripts/nano-banana.mjs call gemini_generate_image <参数.json>`，参数、提示词模板和登记规则见 [docs/reference/nano-banana.md](../../../docs/reference/nano-banana.md)；额度宽裕，放心用），原图存 `scripts/fish/refs/<种>-{dorsal,ventral}.jpg`，提示词、日期、参照照片登记到 `sources.json` 的 `generated`。额度确实不够（`node scripts/nano-banana.mjs quota`）才先不补，腹面用 `grade` 提亮，并在报告里写明。
5. `facts`：文献的鳍条数、鳞数、最大体长、来源链接。`rays.<鳍>` 按文献根数描线。
6. 跑：`python -X utf8 scripts/fish/photo.py <种> && python -X utf8 scripts/fish/compose.py <种> && python -X utf8 scripts/fish/measure.py <种> --sheet`。
7. 新鱼种还要在 `desktop/src/fish/species.js` 的 `REAL` 里加一行 `real({...})`（照抄神仙鱼那行，`sl`、`ratio`、`deep`、`max`、`temp` 按文献；`count` 按规格 2.2 节）。改这个文件时只加自己的那一行，改前重新读。

## 四、取图与门禁（要开发服务器，显卡排队）

- 开发服务器：`http://127.0.0.1:5195`。先 `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5195/` 确认返回 200。**不要自己再起一个**；挂了就报告主线程。
- 显卡由 `tools/slot.py` 排队，最多三路同时跑。多开不会出错，只会变慢。
- 取图：`python -X utf8 tools/fishshot.py <输出目录> --scene <缸> --ids <种> --kinds side,mouth,belly,top,front,tail --sheet --fresh`。**改过模型一定要加 `--fresh`**，否则拍到的是旧模型。只看颜色时加 `--views albedo`。
- 门禁：`python -X utf8 tools/fishgate.py <种> --scene <缸> --fresh`，大约 6–10 分钟。只跑一部分时用 `--only light,lamps,color,eye,rim,glass,bend,vary`。
- 游动清晰：`python -X utf8 tools/fishmove.py <输出目录> --scene <缸> --id <种>`。
- **门禁只在收尾时跑一次**。改动期间只用 fishshot 和 measure 看当前改的那一处。

鱼种所在的缸：剑尾雌雄 → `classic`；青鳉雌雄 → `iwagumi`；虾虎 → `ashy`；神仙鱼 → `planted`。

## 五、常用选项（species/<种>.json，默认都关）

| 选项 | 所在 | 作用 |
|---|---|---|
| `flip` `pitch` `roll` | shape | 摆正 |
| `base` `nose` `thin` `crest` `lift` | shape | 尾鳍基位置、吻端长度、鳍与躯干的厚度分界、背腹脊线、离体多远算鳍 |
| `fins.<鳍>` = [x0,x1,y0,y1,z0,z1] | shape | 各鳍的框；`vote` 按连通块归类 |
| `roots` [[x0,x1,角0,角1]] / `keep` | shape | 鳍根范围手工给 / 这片尖刺是真肉，不补平 |
| `bodyAt` [[x,z,r]] | shape | 圆内离体的面归回躯干（鼓眼、鼻孔） |
| `tip` `tipClose` `lip` `lipsBody` | shape | 吻端截齐、嘴缝闭合、上颌后收、唇归躯干 |
| `crop` `drop` `symTail` | shape | 派生模型（雌剑尾）：剪剑、丢生殖足、尾柄上下对称 |
| `eye` {x,z,r,dig,pupil,tone,L,R,depth} | bake / compose | 眼的位置与大小、眼窝挖多深 |
| `rays.<鳍>` {x,a,n,width,fork,plain,root} | bake / rays | 鳍条描线：根的 x 范围、走向角、根数。`x` 必须落在该鳍贴图的范围里（看 bake.json 的 planes.lo/hi），落在外面的鳍条画不出来；奇鳍的不透明鳍根只铺在 `x`（写了 `root` 就用 `root`）那一段，悬空的后段保留膜 |
| `borrow` `borrowOdd` `mirrorTail` `rootClip` | bake | 借鳍、翻尾鳍下叶、偶鳍根部裁掉一截 |
| `patch` [[x,z,rx,rz,dx,dz]] | compose | 补洞：颜色由四周补，细节从 (dx,dz) 外借。借的源头不能落在另一块补丁或过曝区里，否则补出来是光板；`borrowSig` 调借的细节尺度（默认 14 像素） |
| `clear` `pale` `finGlare` | compose | 鳍的透明度系数、发白程度（按鳍名，偶鳍写 `pectoral` / `pelvic`）、压掉标本鳍上的白斑 |
| `pectoral.droop` `pelvic.droop` `pelvic.sink/fan` | compose | 偶鳍下垂角、往身体里埋多深 |
| `pelvic.splay` | compose | 腹鳍鳍面绕鳍轴转的角度（度，默认没有）：下缘往外张。吸盘虾虎左右腹鳍愈合成吸盘，转 75° 左右在腹面拼成浅杯 |
| `rays.<鳍>.priorW` | rays | 描线时大致方位 `a` 的权重（默认 0.10）。鳍上横着的色斑（红鼻剪刀尾鳍的黑白斑）把纹理走向带偏、鳍条进不了上下叶时加大到 1–3 |
| `snoutSkipEye` `tailFan` `film` `rayAlpha` `pale` | compose | 吻端取色避开眼窝、尾鳍、鳍的透明度 |
| `widthAt` | measure | 体宽在哪个 x 处量 |
| `facts.width` | measure | 没有真实正面、俯视照时的体宽依据：`{ratio:[lo,hi], of:'SL'|'TL', src}` 文献比例；或 `{painted:'refs/<种>-dorsal.jpg', span:[a,b]}` 补绘背面图（取离吻端 a–b 全长这一段里最宽处，误差 ≤ 5%，报告里标“补绘参照”） |
| `pigThick` | compose（照片路线） | 鳍的厚度图里色素的权重（默认 0.95）。黑斑多的鳍（神仙鱼）色素会把鳍条的峰压平，量具数不出鳍条 |
| `photo.finPhoto` / `finNoBlue` / `finNoRed` / `finDark` / `finLight` | photo | 按鳍名：整片按比例取照片色（不透的灰银鳍）/ 鳍缝里透出的蓝背景压成灰 / 这片鳍没有红色素（偏红的是后面别的东西）/ 比中位暗的是黑色素 / 比中位亮的是白斑色素 |
| `photo.finInk` | photo | 按绝对亮度给鳍加深色素（熊猫鼠背鳍前缘的黑） |
| `blueGuan` | compose | 蓝斑记进反光层的比例（默认 0.5）。黑斑本来偏蓝的鱼（三角灯、熊猫鼠尾柄）调低，不然黑斑发青灰 |
| `barbels` | compose | 口须：`[{at:[x,z], dir:[dx,向外,dz], len, r:[根,梢], droop}]`，口角两侧镜像 |
| `recolor` | compose → `recolor.py` | S′ 路线：扫描形体不变，花色换成目标种的照片。`side` / `top` 各写照片、吻端、尾鳍基与上下（左右）轮廓折线，`sigma` 留多大尺度的扫描细节，`keep` 保留多少扫描原色。见脚本开头的说明 |
| `facts` | measure | 文献值：鳍条数、鳞数、来源链接 |

species.js 里 `skin` 的选项：`shift / hue / deep / iris / irisRough / hen / henKeep / henFat / buck`（见 `src/fish/skin-real.js` 开头的 K）。

## 六、交回的报告

- 改了什么：贴出参数 diff。
- 量具读数：measure 每一行“没过”都要列出，门禁也一样。
- 对照审查意见逐条说明：改好了、改了一半，还是没改及原因。附上能证明的图片路径（fishshot 的 jpg）。
- 需要主线程加的公共选项，以及发现的量具 bug。
