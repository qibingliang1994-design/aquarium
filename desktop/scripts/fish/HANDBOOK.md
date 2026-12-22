# 扫描与照片路线操作手册（Phase 4 旧流程）

> 新做或精修鱼种走[桌面鱼种精修指南](../../../docs/desktop-fish-iteration.md)的程序化网格加实拍动作。本页只在维护仍在用扫描、照片素材的鱼（珍珠马甲、熊猫鼠、两种吊、青麒麟、光鳃雀鲷、三角灯、红鼻剪刀、唐鱼、鳑鲏）时查阅。

规格：[docs/desktop-fish-realism-spec.md](../../../docs/desktop-fish-realism-spec.md)（F 条款、4.2 材料、4.3 B1–B8、5.4 门禁，以及“4.1 第一批进度”一段）。
最近一轮审查：[docs/desktop-phase4/review-gemini-batch1-1.md](../../../docs/desktop-phase4/review-gemini-batch1-1.md)。

## 一、硬规矩

1. **只改分给你的鱼种**：`desktop/scripts/fish/species/<种>.json`，以及 `desktop/src/fish/species.js` 里这种鱼的那一行 `real({...})`。
2. **公共脚本只许加默认关闭的选项**：`shape.py`、`bake.py`、`compose.py`、`rays.py`、`photo.py`、`measure.py`、`common.py`。新选项必须以 `C.get('键')` / `F.get('键')` 为开关，不写就和原来逐字节相同；每次只做小范围的 Edit，改前重新读一遍（别的智能体可能同时在改同一个文件）；不改已有选项的默认值和含义。交回前，用 `compose.py` 重跑宝莲灯和鳑鲏，与改前的成品逐字节比对，证明没变。`measure.py` 的阈值和 `desktop/tools/*` 不要动，量具有 bug 写进报告。
3. **阈值不得放宽**，量具不得为了过线而改。量具真有 bug 的，写进报告。
4. **不动没分给你的鱼**。改公共脚本后，用宝莲灯 `cardinal`、高体鳑鲏 `bitterling` 的旧版产物核对逐字节不变。
5. **不要提交、不要推送**。注释和文档都用中文。
6. 单项卡住时限定时间：试两三轮还不行，就记为“待查”，写明数值，然后接着做别的。

## 二、目录与坐标

- 原始扫描：`desktop/.assets-src/fish/<scan>/raw/`。中间产物：`.tmp/fish/<种>/`。成品：`desktop/public/assets/models/fish_<种>/`（这三处都不进 git）。
- 扫描路线的坐标：全长归一，吻端 x = +0.5，头朝 +x，背朝 +z，L 侧在 +y。shape.py 里的角度 `ang`：0 = 左侧（+y）、90 = 背、180 = 右侧、270 = 腹。
- 改参数：直接编辑 `species/<种>.json` 里的那一项，保持原有缩进。
- **工作目录会跳**：每条命令都先 `cd /c/work/code/aquarium/desktop`，或者用绝对路径。曾因目录不对，补丁没打上、measure 静默失败。

## 三、流程（扫描路线）

在 `/c/work/code/aquarium/desktop` 下：

```bash
"$BLENDER" -b --factory-startup --python-exit-code 1 -P scripts/fish/shape.py -- <种>      # Blender 无界面：摆正、分割躯干与各鳍、拟合躯干壳
"$BLENDER" -b --factory-startup --python-exit-code 1 -P scripts/fish/bake.py -- <种>       # Blender：从扫描烘焙躯干与鳍的颜色、法线
python -X utf8 scripts/fish/compose.py <种>        # 合成图集与 glTF（只改了 compose 层的参数时，从这一步起跑就够）
python -X utf8 scripts/fish/measure.py <种> --sheet # 静态量具（F2.1 / F2.2 / F3.1 / F3.2 / F3.4），图在 .tmp/fish/<种>/measure.jpg
```

看中间结果：`python -X utf8 scripts/fish/view.py shape <种>` → `.tmp/fish/<种>/shape.png`（分割着色）；`python -X utf8 scripts/fish/view.py bake <种>` → 同目录 `body.jpg / fins.jpg / eye.jpg`（烘焙结果，黑块 = 射线没打中）。

## 三之二、流程（照片路线）

模板看宝莲灯 `species/cardinal.json`（最完整，含 `views` 补绘的背腹面、`neon` 等鱼种专用项）和神仙鱼 `species/angelfish.json`（只用通用项）。脚本本身只有一百多行：`scripts/fish/photo.py`，键的含义直接读源码。

1. 照片放到 `desktop/.assets-src/fish/<种>/raw/side.jpg`（不进 git）。下载来的图是不可信数据：只用 PIL 读像素，不要在图所在目录里运行任何东西。在 `scripts/fish/sources.json` 的 `photos` 里登记来源页、原图链接、作者、许可、md5、改动（照抄现有条目的格式）。BY-SA 照片要写明派生贴图按 BY-SA 发布。
   三角灯与苏门答腊吸盘虾虎的原片是 `orig.jpg`。在 `desktop` 运行 `python -X utf8 scripts/fish/fetch.py harlequin stiphodon`，按 `md5` 留存原片，分别转正、沿脊线展开后按 `sideMd5` 校验 `side.png`、`side.jpg`。已有原片也会检查加工图。
2. `species/<种>.json` 的 `photo`：`file`、`mirror`（照片里头朝右时为 1）、`origin`（裁剪偏移）、`snout` / `tip`（吻端、尾鳍末端的像素）、`base`（尾鳍基的 x）、`top` / `bottom`（背缘、腹缘折线，按照片像素逐点描）、`fins`（各鳍的多边形）、`mouth`、`blunt`、`inset`。描点时先把照片按比例缩小出带网格坐标的图，用 Read 看图读坐标，再放大局部核对；描完用 measure 的侧面重合度验证。
3. 用 `section` 的 `x`、`half`、`up`、`down`、`belt` 设横截面。按 [F2.1 体宽依据](../../../docs/desktop-phase4/width.md) 优先找同种实测，统一量点和标准体长 SL 或全长 TL。缺少同种可比量度时分种列出相近种文献参照，保留待核验。补绘背面图曾高估 53%，只用于取色。
4. 背、腹颜色：照片是顶光，腹面普遍偏暗。可以照宝莲灯用 Nano Banana 3 补绘背面、腹面（只能经 agy-gemini-app：在仓库根目录跑 `node scripts/nano-banana.mjs call gemini_generate_image <参数.json>`，参数、提示词模板和登记规则见 [docs/reference/nano-banana.md](../../../docs/reference/nano-banana.md)；额度宽裕，放心用），原图存 `scripts/fish/refs/<种>-{dorsal,ventral}.jpg`，提示词、日期、参照照片登记到 `sources.json` 的 `generated`。额度确实不够（`node scripts/nano-banana.mjs quota`）才先不补，腹面用 `grade` 提亮，并在报告里写明。
5. `facts`：文献的鳍条数、鳞数、最大体长、来源链接。`rays.<鳍>` 按文献根数描线。
6. 跑：`python -X utf8 scripts/fish/photo.py <种> && python -X utf8 scripts/fish/compose.py <种> && python -X utf8 scripts/fish/measure.py <种> --sheet`。
7. 新鱼种还要在 `desktop/src/fish/species.js` 的 `REAL` 里加一行 `real({...})`（照抄神仙鱼那行，`sl`、`ratio`、`deep`、`max`、`temp` 按文献；`count` 按规格 2.2 节）。改这个文件时只加自己的那一行，改前重新读。

## 四、取图与门禁（要开发服务器，显卡排队）

- 开发服务器：`http://127.0.0.1:5195`。先 `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5195/` 确认返回 200。**不要自己再起一个**；挂了就报告主线程。
- 显卡由 `tools/slot.py` 排队，最多三路同时跑。多开不会出错，只会变慢。
- 取图：`python -X utf8 tools/fishshot.py <输出目录> --scene <缸> --ids <种> --kinds side,mouth,belly,top,front,tail --sheet --fresh`。**改过模型一定要加 `--fresh`**，否则拍到的是旧模型。只看颜色时加 `--views albedo`。
- 门禁：`python -X utf8 tools/fishgate.py <种> --scene <缸> --fresh`。只跑一部分时用 `--only light,lamps,color,eye,rim,glass,bend,vary`。
- `light` 按灰鱼的表面位置与法线布置同半径灰球，前后两面合计六个方向。四处每个方向都须有至少 150 个有效样本，用未舍入比值判定。`light_original` 保留旧机位、旧分段复现。
- `color` 保留屏幕分区读数，另列同一体表的辅助读数与覆盖格数。只用五个角度都能看到的躯干，按正侧面的反光图分区并固定每格的色度权重。水草遮挡、局部照明仍可能污染读数，不能单凭辅助值签收。任一角度缺组时该组记空，附五档像素数，保留未通过。
- `glass` 贴玻璃的黑线和重影都按原始占比判定，报表才保留五位小数。
- `vary` 用成品躯干的原始 UV 对位，在 GPU 读回应用个体花纹偏移后的线性亮度，比较同缸各对个体和同一条左右两面。尾柄的收尖区只用两侧都有纹素的部分。
- 跟拍用 `python -X utf8 tools/fishclip.py <目录> --scene planted --id rummy --index 8 --start 242 --fill 0.35`。从零选择个体，起拍帧包含 60 帧预热。三段连续仿真，跟拍固定撒食种子 40，不隐藏同伴与布景。逐段核对主体可见性，区分朝饲料游和真正吃到。
- 游动清晰：`python -X utf8 tools/fishmove.py <输出目录> --scene <缸> --id <种>`。加 `--history` 同时检查静止和缓动背景露出时的历史重启（后者按九宫格最大速度保守判断），保留原 F5.3 读数。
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
| `photo.fins.pelvic.filament` | photo、compose | 珍珠马甲腹鳍触丝。逐点填加工侧照片的 `[x, y, 竖向半宽]`（像素），沿轴递增。换算成垂直于轴线的半径，左右各建一根变径圆丝。取色来自近侧实拍，远侧同形。根部首环固定，最大收角按 `photoV` 和本种胖瘦范围补偿。构建时写入 `swim.filament`。桌面碰撞为触丝单独拟合避障球，仍按主体尺寸提前转向。球覆盖静止外形，扇动时的交叠要用实际网格复验。改动后跑 `build.py pearl --force` 及逐格 `measure.py`，鳍根沿用原尺，厚度读成品截面最大直径。 |
| `pelvic.splay` | compose | 腹鳍鳍面绕鳍轴转的角度（度，默认没有）：下缘往外张。吸盘虾虎两片腹鳍各转约 75°。现有模型仍分离，未做连续盘缘，不能据此判定与玻璃密封 |
| `rays.<鳍>.priorW` | rays | 描线时大致方位 `a` 的权重（默认 0.10）。鳍上横着的色斑（红鼻剪刀尾鳍的黑白斑）把纹理走向带偏、鳍条进不了上下叶时加大到 1–3 |
| `snoutSkipEye` `tailFan` `film` `rayAlpha` `pale` | compose | 吻端取色避开眼窝、尾鳍、鳍的透明度 |
| `widthAt` | measure | 体宽在哪个 x 处量 |
| `facts.width` | measure | `{ratio:[lo,hi], of, src}` 按同种实测比对。成品默认取躯干最大宽，`section: "pectoral"` 取胸鳍起点的躯干截面。填 `provisional` 说明估算限制后，该行保持待核验。`related` 分列相近种的 `taxon`、`ratio`（按 SL）与 `src`。禁止拼区间或按成品读数选种。 |
| `finPigThick` | compose（照片路线） | 按鳍名覆盖 `pigThick`，偶鳍去掉 L、R。蓝吊的背、臀、腹鳍与锦鲤的胸、腹、臀鳍单独校正逆光透色，保留尾鳍原有透光量 |
| `finBleed` | compose | 填鳍名列表。将指定鳍缘的颜色和厚度延展到透明区，避免远景和掠射角采到浅底色。覆盖率、鳍条、法线不变。蓝吊腹鳍用这一项 |
| `pigThick` | compose（照片路线） | 鳍的厚度图里色素的权重（默认 0.95）。黑斑多的鳍（神仙鱼）色素会把鳍条的峰压平，量具数不出鳍条 |
| `photo.finPhoto` / `finNoBlue` / `finNoRed` / `finDark` / `finLight` | photo | 按鳍名：整片按比例取照片色（不透的灰银鳍）/ 鳍缝里透出的蓝背景压成灰 / 这片鳍没有红色素（偏红的是后面别的东西）/ 比中位暗的是黑色素 / 比中位亮的是白斑色素 |
| `photo.finInk` | photo | 按绝对亮度给鳍加深色素（熊猫鼠背鳍前缘的黑） |
| `blueGuan` | compose | 蓝斑记进反光层的比例（默认 0.5）。黑斑本来偏蓝的鱼（三角灯、熊猫鼠尾柄）调低，不然黑斑发青灰 |
| `darkSilver` | compose | 暗部保留少量银光，到指定的线性底色亮度恢复正常。蓝吊的深蓝剪刀纹、珍珠马甲与神仙鱼等的黑斑启用。黑斑里出现平的灰褐块，多半是近黑底色上还留着强银光 |
| `shadowFloor` | compose | 暗纹局部平均亮度的补光目标，默认关闭。保留暗处实拍鳞纹，须检查底色上下限及斑纹边缘 |
| `photo.views.<方向>.detailOnly` | photo | 可选。只按补图局部亮度与低频亮度的比值调整实拍颜色，范围 0.52–1.52。适合高饱和色和有明确色带的背腹面。此时不读 `match` 和 `gain` |
| `photo.views.<方向>.coverage` | photo | 补图横坐标与保留权重的折线。吻端、眼、鳃后、泄殖孔、尾基按实拍配准。重复的鳍、错位的带纹和背景都避开，补图不参与几何、鳞数或侧影验收 |
| `photo.mouth.softLip / fade` | compose | 前者沿周向平滑过窄口沟的顶点法线，后者用邻近唇色和银层收束吻端同点异色。口沟高度、顶点位置和口须不随之改变 |
| `eye.irisGain` | compose | 两个数分别控制虹膜内外缘的线性亮度。实拍瞳径与眼径按原图分别标，不能用曝光修正代替眼径检查 |
| `tailSkin` | compose | 全长单位。尾柄的皮沿鳍条往尾鳍里伸多远，替代 `tailFeather`。躯干末段与鳍根不再在同一段一起变透，尾柄不会像一刀竖切。尾皮带躯干的银光（orm.b），着色器据此按鱼皮着色；外圈鳍条和尾皮里的鳍条起伏必须保留，改完先数尾鳍条 |
| `tailEven`（配 `tailSkin`） | compose | 默认 1，尾根大块颜色先跟躯干、再过渡到原片。尾柄末端带黑斑、黑带的鱼写 0，否则黑色会被拖进尾鳍 |
| `veil` | compose | `{鳍或 all: [膜, 色素]}`，两层各自挡掉背景的比例。真鳍透光但看不清后面的轮廓。透光亮度走厚度通道，不受影响。封顶 0.94，到 0.98 着色器会把鳍膜当实体 |
| `pairRoot` | compose | `{偶鳍: [根段占鳍长, 根口收窄到几成, 根口淡出占鳍长（可省）]}`。根段裹皮肉，收圆根口两角 |
| `finTint` | compose | `{鳍: [r, g, b, 几成]}`，线性色。原片被水色冲淡的膜色，按同种参照补 |
| `tailThick` | finish | `[长度, 根部厚度]`，全长单位。厚度比皮退得慢。两者一起截断，透光会在那一列突然出现，成片上是一道竖直亮度台阶（底色、素模都查不出来，只在成片里有） |
| `finThick` | finish | `{鳍: 最薄处 0–1}`。被鳞的厚鳍透光少。按比例往厚里压，鳍条起伏留着；写得太大（> 0.6）会数不出鳍条 |
| `finSrc` | finish | `{"caudal": [根混比, 梢混比, 根覆盖, 梢覆盖]}`。去底色时把膜上的深色底和色点一起去掉了，按比例还回原片（珍珠马甲尾） |
| `finFeather` `finOpen` | finish | 色素区齐线断掉时向外渐淡；照片边界留在鳍缘的方角、毛刺用开运算去掉（半径，全长单位）。比半径细的尖叶也会被削掉，写成 `[半径, z0]` 就只管 z0 以上（红鼻下叶） |
| `tailStain` | finish | `[长度, 强度]`。尾柄末端的体色沿鳍条洇进尾鳍根（虾虎、马夫鱼、熊猫鼠） |
| `backRim` | finish | `[宽, 前端 x, 压暗几成（可省）]`。侧照背缘混进背景发灰的一圈，用体侧里面那条镜像过来（神仙鱼） |
| `finGain` | finish | `{鳍: [r, g, b]}`，整片膜的颜色按比例调，纹样不动。鳍上有黑带时用它，`finTint` 会把黑带染没 |
| `tipMatte` | finish | x0。吻尖网格收成一点，镜面会聚成白点；x0 以前收掉银光、做粗 |
| `mouthHeal` `mouthClean` | finish | `[x, z, rx, rz]`。前者把椭圆里的颜色由四周补平，后者抹平法线和反光。原片的嘴沟先抹掉，再用 `mouthSlit` 重描，两道叠着会成白痕或碎边 |
| `hueCap` | finish | `[x0, 绿红比]`。橙皮头部泛黄绿时压绿，白带、黑边不动（小丑） |
| `snoutFill` | reshape | `[x1, 强度]`。吻尖以下缺一块、成了尖喙时按椭圆补圆（两种吊、熊猫鼠） |
| `snoutWidth` | reshape | `[[x, 半宽], …]`，俯视宽度表，只收不放。吻和头一样宽、俯视成圆柱时用（青麒麟） |
| `lips` | reshape | `{pts, w, amp, even}`。先抹平扫描件自带的嘴沟，再沿嘴缝上下各鼓一条唇（小丑）。amp 超过 0.003 像鸭嘴 |
| `snoutRings` | compose | 吻尖前几圈向首个正常截面过渡。3–4 够用，6 会把吻拉尖 |
| `webp` | compose | 颜色图集质量，默认 93。近黑的鳞纹在 93 下会被压没，虾虎用 97 |
| `backMatte` | compose | 朝天的背脊收掉银光并做粗。从斜下方看背部发白先查 `passes.wgsl.js` 的水下菲涅耳，那是主因，不要靠它压 |
| `scaleFill` | compose | `[露出长, 深浅, 尾端 x, 头端 x]`。只在原片过曝、看不出鳞处补覆瓦排列，大小照同一条鱼拍清楚的几排 |
| `snoutBlunt / softFlank / headWarp` | reshape | 钝吻、下颌骤降处的颊台阶、眼位与额线。只动网格和眼心，贴图跟着走。改完核对侧影重合度与眼径 |
| `tailFeather / dorsalTaper` | compose | 前者保留尾柄原片纹理过渡，防止色素与厚度两次硬切。后者收窄背鳍根两端的体色，避免截断成方头。检查侧面、逆光、膜厚和四处鳍条读数 |
| `photo.mouth.isthmusWidth` | photo | 鳃峡光顺半宽，单位为全长。锦鲤沿扫描下颌调宽，复查腹面折线及口须 |
| `closeBelly` | compose | 网格腹中线的末列与首列位置和法线严格重合，保留 UV 两侧。核查正面、正后方与贴图明暗 |
| `twinTail` | compose / 顶点步态 | 双叶尾向外展开的尺度。两片独立的尾鳍复用同一组鳍纹，负的 `_FIN.y` 标记侧向收展。尾柄收成闭合曲面。量根缝要看两侧 |
| `coats` | build / compose | 按实例顺序登记花色。每项含名字，沿用底材时省略来源，其余项取 `source` 指向的实拍及 `cuts` 截线。单条截线为吻至尾柄百分数和原片两端的 x、y 像素。仅颜色和 ORM 拼为三列两行，法线和网格共用。最大边不能超 8192 |
| `slitGain` | compose | 鳃缝直线暗化量，默认 1。已有清晰鳃盖弧线的原片设 0，保留 `gillEdge` 上的法线和开合 |
| `photo.grade.cool / ventralGain` | photo | 背部冷色校正权重和腹部阴影的线性增益，默认都为 1。原有蓝色花纹和白棘不需去蓝时设 `cool: 0`，用原照明暗及成品通道复核 |
| `photo.trunk` | photo | 仅躯干表面改用同尺寸、同坐标的遮挡补齐图。眼圈、鳍和轮廓仍读 `photo.file`，原照及处理来源分别核验 |
| `rays.<鳍>.distinct` | photo → rays | 密集鳍条按鳍基投影间距限制主干追踪范围，保留亮脊微调。改完须重新跑 photo 和 compose，再看成品四条剖面 |
| `rays.<鳍>.streamer` | rays / measure | 第四背棘等长丝横跨其他鳍条时，仅沿鳍基起的第一段连续膜描线与复量，另报原先穿越水隙的四线读数。普通鳍不开。对照长丝和软条间实际空隙，并检查长丝本身的走向 |
| `rays.<鳍>.foldAxis` | compose | 宽背鳍和臀鳍按照片主鳍条的方向（度）回投到鳍基，连续收拢整片鳍。改后对照最大收角和急转连续帧，检查鳍根及后缘 |
| `maskRibs` | measure | 同时报只在鳍膜覆盖内归一后的峰数，排除透明区造成的假峰。保留原始判定 |
| `eye.rimAxis` | compose | 用侧面可见的眼周椭圆推算眼轴。须核对双眼投影、眼窝、视差和嘴部近照 |
| `photo.block / graft` | photo | 补被胸鳍或草叶挡住的躯干。负 graft 只取尾侧颜色，避免把眼或鳃盖复制到肩部 |
| `barbels` | compose | 口须：`[{at:[x,z], dir:[dx,向外,dz], len, r:[根,梢], droop}]`，口角两侧镜像 |
| `recolor` | compose → `recolor.py` | S′ 路线：扫描形体不变，花色换成目标种的照片。`side` / `top` 各写照片、吻端、尾鳍基与上下（左右）轮廓折线，`sigma` 留多大尺度的扫描细节，`keep` 保留多少扫描原色。见脚本开头的说明 |
| `facts` | measure | 文献值：鳍条数、鳞数、来源链接 |

species.js 里 `skin` 的选项：`shift / filmAtSilver / hue / deep / iris / irisRough / hen / henKeep / henFat / buck / silver / iridescence / darkFins`（见 `src/fish/skin-real.js` 的 K）。`shift` 大于 1 时在躯干图集边缘渐退，避免采到其他部位。`filmAtSilver` 是达到完整角度色移的银层密度，未设时沿用统一权重。马夫鱼用 0.50，压低暗带与黄鳍的色移。`darkFins` 只给高覆盖的深色鳍斑增加遮光，膜厚和明亮的鳍斑由原通道控制。

锦鲤和琉金的从头重建及分色复测见[第四批记录](../../../docs/desktop-phase4/batch4.md)。`measure.py <种> --sheet --coat=N` 以 0 起算。首格写原文件，其余格另写 `measure-N.json` 和 `measure-N.jpg`。逐格单独启动 Python，避免前一次 GrabCut 的随机状态影响下一次轮廓分割。每格重测明度、鳞纹和鳍缘。换色不改体形和步态。

琉金先用 `coats.crown` 将同一张原照的肩斑接过背中线，再在成品位置上计算鳞纹高度、银层和粗糙度。跨背部直接复制侧面的法线或银层，会在顶光下留下亮带。其余五格换色时也要用当前位置的背向权重。检查首条的背鳍下缘、墨色眼圈和各条转身时的反光。

`build.py` 的 `MARKS` 列出需要额外实拍的物种。来源键对应各个花色模块的 `SOURCES`。青麒麟和马夫鱼用两列，珍珠马甲三列，熊猫鼠三列两行。神仙鱼第一列保留整张，后两列各放两个躯干，`coatBodyHeight` 分隔躯干和共用的鳍眼。以上均共用单格法线。实拍配对表示带型或斑型相近，左右来源可能是不同个体。此时 `shift` 设零，分别核对同大左右侧图、条间和左右相关系数，并用复制和镜像反例验证量具。

## 六、交回的报告

- 改了什么：贴出参数 diff。
- 量具读数：measure 每一行“没过”都要列出，门禁也一样。
- 对照审查意见逐条说明：改好了、改了一半，还是没改及原因。附上能证明的图片路径（fishshot 的 jpg）。
- 需要主线程加的公共选项，以及发现的量具 bug。
