# 13 景效果图差异审查与 Agent 交接

2026-12-15 · 基准 `main@9c0b13e`（v2.4.0） · **审查已完成，以下优化待实施**。本轮只交接，暂不修复。不考虑旧版兼容。

## 接手先读

先做 **林间小河、大户外池塘的岸线** 和 **经典混养、珊瑚礁的落地关系**。这四景能分别检验岸与水、木与石、礁与砂能否连成一体。保留原机位对照，林间小河另在改前就固定能看见岸线的补充机位。地形和布局稳定后再调水面、材质和默认取景。继续提高分辨率、MSAA 或统一加密草丛，解决不了木头离岸、桥脚落在平砂和礁体过薄。

- **证据**　对照[上一轮计划和四联图](aquascape-plan.md)及[初审记录](aquascape-review.md)，逐景查看 13 张概念图、13 张调整后主视图、13 张斜侧图，另看 1 张户外默认远景。主视和斜侧沿用仓库中的日景截图，主批次更新于 `29ba5c7`。复核没有重跑实时渲染、动态或性能测试。
- **口径**　上轮通过的是构图、焦点和留白。下文百分比沿用本次人工目测的概念图接近程度，只帮助定位差距，不作像素相似度、进度或验收门槛。斜侧图用来检查空间关系，概念图没有对应侧视。静帧无法证明游动穿模、闪烁、帧率或具体着色器成因。
- **保护范围**　保留 13 个预设的 `id / presetId / theme / tank`、鱼种与数量、可编辑性及连续游域。经典混养保留缸盖、深蓝背景、气石、8 种 64 条鱼，枝梢留在水线下。无需复刻概念图里的出缸树枝或减少鱼数。用新建的隔离环境验证当前预设，不做旧存档迁移，不清玩家数据，不覆盖历史截图、测试基准或他人工作。
- **易混名称**　锦鲤石庭是 `pond`（缸型 `zen`），睡莲池塘是 `lotus`（缸型 `pond`），大户外池塘是 `outdoor`。其中睡莲池塘与大户外池塘属于自然水域。

## 任务分配与依赖

以下是建议分工，文件为排查入口。领取任务时先认领编号、场景和实际写入文件。优先用现有物件验证布局，无法达到逐景验收条件时再动共用代码。表中物件目录为 `src/scenes/items/`。

| 编号 | 范围与负责人 | 先做什么 | 写入边界与交付 |
| --- | --- | --- | --- |
| A · 基线与集成 | 1 名集成人，贯穿全程 | 记录当前提交、工作区、截图条件和 13 景清单。为四个样板先拍改前图 | 独占 [presets.js](../src/scenes/presets.js)。各组交场景 ID、物件 ID、建议坐标、缩放和旋转，由 A 分批应用并核验清洗后结果。最终汇总回归 |
| B · P0 岸线和地形 | 自然水域，先 river、outdoor，再 stream、lotus | 画出干岸、浅水、深槽的边界。用树根、石脚、暗部跨过水线。检查地形和可游区域是否一致 | [natural-shells.js](../src/scene/natural-shells.js)、[pond-shape.js](../src/scene/pond-shape.js)、[bed.js](../src/scene/bed.js)、[bed-material.js](../src/scene/bed-material.js)、[shore.js](../src/scenes/items/shore.js)、[wetland.js](../src/scenes/items/wetland.js)。交俯视岸线与低机位水线图 |
| C · P0 硬景接地 | 先 classic、reef，再 ashy、garden 和石景 | 大形先定，主根压石、礁脚入砂、碎石由密到疏。斜侧确认受力点，再检查接触阴影和障碍范围 | [root-wood-geo.js](../src/scenes/items/root-wood-geo.js)、[reef-arch-geo.js](../src/scenes/items/reef-arch-geo.js)、[sand-path.js](../src/scenes/items/sand-path.js)、[bed-contact.js](../src/scenes/bed-contact.js)、[contact-shadow.js](../src/scenes/contact-shadow.js)。交根脚和洞口特写及通行结果 |
| D · P0 水面与光照 | 四种自然水域，另用 classic、reef 作对照 | 固定地形，分开看倒影、透射、岸影与水下衰减。低视角要有景物倒影，俯视能辨深浅和鱼。先查实际走的渲染路径 | [water-pass.js](../src/scene/water-pass.js)、[water-reflect.js](../src/scene/water-reflect.js)、[tank.js](../src/scene/tank.js)、[daynight.js](../src/scene/daynight.js)。交单变量对照、昼夜与低档回归 |
| E · P1 石材和植被 | iwagumi、donha、pond 检查岩石，planted、yururi 检查草层 | 分开试主副石差异、断面、白筋和苔斑。先做高低与前后遮挡，再调叶色与重复纹理 | [stone-geo.js](../src/scenes/items/stone-geo.js)、[stones.js](../src/scenes/items/stones.js)、[moss-shell.js](../src/scenes/items/moss-shell.js)、[plants.js](../src/scenes/items/plants.js)、[leaf-shapes.js](../src/scenes/items/leaf-shapes.js)。交远景轮廓和近景重复度对照 |
| F · P1 镜头 | 9 个玻璃缸，复核自然水域 | 检查默认画面中灯带、玻璃侧边和底床厚度占比。先保住完整缸景和主体，再试距离、目标点与视角 | 仅 [main.js](../src/main.js) 的机位逻辑和 [tank-styles.js](../src/scenes/tank-styles.js) 的机位配置。样板期 `river` 的例外分工见下文。交旧机位同角度对照、新默认图和窄屏图 |
| G · P2 局部精修 | garden 小品及鱼体与环境光 | 桥头接地由 C 先处理。再看桥、太湖石、石灯与瓷器的尺度和质感。鱼体先随镜头观察明暗变化，有证据再调 | [bridge.js](../src/scenes/items/bridge.js)、[taihu.js](../src/scenes/items/taihu.js)、[porcelain.js](../src/scenes/items/porcelain.js)、[photo-fish.js](../src/fish/photo-fish.js)。不改鱼群行为。远山背板由 D 统一处理 |

**样板期分工**　A 确定四景改前基线，保存每景主视、斜侧的实际坐标、目标点与 FOV。历史斜侧图缺少完整参数，接手时重新定机位并在改前改后复用。B 负责 `river` 的岸形、倒木落点与补充机位试拍，样板期独占 `tank-styles.js`，并负责 [tank-bounds.js](../src/scenes/tank-bounds.js)、[item-meta.js](../src/scenes/item-meta.js)、[scene-runtime.js](../src/scenes/scene-runtime.js) 中相关的边界和放置逻辑。优先用 `look` 试拍。若需改默认机位，只动 `river` 专属配置，不改共用 `NATURAL_CAMS`。B 完成交接后，F 再接管机位配置。共用木材几何由 C 负责，预设仍由 A 统一写入。

**执行顺序**　A 固定基线 → B、C 各做两个样板，D 同时只做原景分层诊断 → A 合入样板，D 在固定布局上验证水面 → 依次处理 stream / lotus、ashy / garden、iwagumi / pond / donha、yururi / planted，E 随对应批次介入 → F、G → A 复核全景。共用文件一次只交给一人，每一批保留独立对照。

**复核依据**　Claude 复看了四个样板的 13 张图并检查几何。下文的木梢高度、岸线位置、礁体进深为静态估算，试摆坐标仅用于第一轮对照。其余九景沿用原审查结论。所有样板仍需在实际运行中复拍。

## 逐景差异与验收

每景按主视、斜侧、建议动作和验收列出。点击图名查看原图。标注的任务编号对应上表。

### 自然水域

#### 1. 林间小河 `river` · 35% · B、D

[概念图](aquascape-review-2026-12-15/scenes/river-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/river-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/river-side.jpg)

- **主视**　目标的树根从左上岸伸入茶色浅水，枝影压在明亮沙滩上。实机木根孤立在水底中央偏左，画面上缘是水下暗砾石坡，远岸水线在画外。
- **斜侧**　斜侧确认木头与可见岸线之间隔着一段水，岸上没有林木遮蔽，难读出林下河湾。
- **机位**　默认 `[0,4.6,2.2] → [0,0.5,0]`，45°、1200 × 675 下画面顶边与水面相交于 z≈−1.17。左后水线估计在 z≈−1.9 至 −2.0，投影高出画面约 93–104 px。改前先保留默认图，再加一组能看清左后岸的固定视角。
- **边界**　当前老根最高约 y=1.32，水面 y=1.84。普通硬景受内侧半深 0.865 限制。单配 `shore` 无效，`boundsFor` 遇到缺少 `volume` 的缸型会提前返回 `DEFAULT_BOUNDS`。B 先验证独立岸域在清洗、运行和编辑拖动中一致生效。保持鱼群半深 0.74 及其他缸型的默认边界。只有带 `land` 标记的物件会走现有岸域分支，避免把所有场景的 `rootWood` 一并放宽。
- **动作**　B 在 `heightField` 让左后岸局部前凸，保留深槽。试用岸土和浅滩两个落点确定倒木倾角，参考 `place` 的 `wood` 分支。A 再调 `river-0` 老根、`river-1` 枝木、`river-2` 至 `river-5` 岩石及 `river-10` 香蒲。让枝影跨过亮砂，保留茶色水。
- **验收**　斜侧沿根能一直追到岸土，中间无水隙。俯视能分辨岸影、浅沙和深水，鱼经过阴影仍可辨。

#### 2. 大户外池塘 `outdoor` · 38% · B、D、F

[概念图](aquascape-review-2026-12-15/scenes/outdoor-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/outdoor-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/outdoor-side.jpg) · [早期默认远景](aquascape-review-2026-12-15/scenes/outdoor-default.jpg)

**机位例外**　历史主视与 `1026d40` 的旧机位 `[0,8.4,12.2] → [0,0.35,0]` 吻合。默认远景拍摄批次较早，机位与当前默认值 `[1.5,11.4,14.2] → [0.2,0.2,0.4]` 吻合。两组匹配均为画面推断。改前改后各拍这两组，另存斜侧 `[11,5.6,7.5] → [0.4,0.2,-0.2]`。

- **主视**　目标右岸向池中突出，树冠、石灯和倒影相连。实机岸石沿椭圆铺开，树间露出大片平草地，鱼的亮度和占比都偏低。
- **斜侧**　低机位能看见更多水面反射，也能看见背景草场直接接到平直天际线，远处缺少树林遮挡。
- **动作**　6 棵松、1 棵枫、2 盏石灯的 `pondD` 都约为 1.15，60 块岸石按近似等角排列。先用 `rOf` 在远岸 x≈1.5 至 4 试出局部石岬，调整 `buildOutdoor` 的岸石疏密，再重排 `outdoor-20` 枫树、`outdoor-21` 石灯和 `outdoor-17`、`outdoor-18` 松树。补远林轮廓，复查树影下的锦鲤。
- **边界**　鱼活动区应满足 `pondD < 0.92`。右后角 (5.42, −3.1) 已约为 0.906，勿向该角继续收岸。改后沿整个活动矩形边界采样，不能只验石岬中心。
- **验收**　默认全景能看清右岸突出与开阔水域。低机位看不到空草场直切天际，石灯、树干和倒影位置对应，近景仍可追鱼。

#### 3. 山间溪流 `stream` · 42% · B、D

[概念图](aquascape-review-2026-12-15/scenes/stream-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/stream-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/stream-side.jpg)

- **主视**　目标的深槽在两道浅滩间转弯，露石处有水纹。实机能看见起伏的河床，画面上下缘仍以水下砾石为主，缺少干岸和浅滩。
- **斜侧**　侧面能看到岸线，但两侧坡面整齐，露岩集中在远侧。河床上亮白卵石与小鱼争抢注意力。
- **动作**　用前后错开的浅滩约束弯曲主槽，近岸也露出干石和湿边。压低零散白石的亮度，局部水纹跟随露岩。
- **验收**　俯视能顺着两道滩读出弯道，斜侧至少能看清一处从干石到浅水再到深槽的连续过渡。

#### 4. 睡莲池塘 `lotus` · 48% · B、D、E

[概念图](aquascape-review-2026-12-15/scenes/lotus-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/lotus-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/lotus-side.jpg)

- **主视**　目标两片浮叶从左上和右下切入，留出斜向水道。实机两簇更靠上，叶片偏黄绿，直茎、投影比水面反光更醒目。
- **斜侧**　斜看两团花叶的距离更明显。近岸草地较光滑，岸上及水下的长茎有规律地聚成束。
- **动作**　把一组叶片向右前岸展开，另一组留在左后。调整叶片朝向、大小与冷暖，打散平行长茎，给中央水道留出天光。
- **验收**　两簇从对角进入画面，水道不断。斜侧能看见叶片贴水与局部倒影，近岸没有成排露出的直茎。

### 木、礁与园林

#### 5. 经典混养 `classic` · 68% · C、F

[概念图](aquascape-review-2026-12-15/classic-concept.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/classic-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/classic-side.jpg)

- **主视**　看主木上方和砂路入口。目标里大枝伸向右上，石台被根系压住。实机主木缩在缸中部，板岩横向排开，金鱼与灯带先吸引视线。
- **斜侧**　斜侧能看出砂路确实连通。石台前沿很齐，木根跨到前景石面上的部分较短。
- **动作**　`classic-0` 缩放 1.72，已接近上限 1.8。先从 x=−0.88 向左试移约 0.3，核对清洗与运行时有无回弹。错开 `classic-1`、`classic-2`、`classic-5` 的前后位置、朝向和顶面高差，碎石接到砂边，保留三段砂路。仍不够时再局部延伸右上枝和前根，复核共用木形的 river、ashy。最后检查灯带和取景。
- **验收**　缩略图先读出左侧木石组合和右侧游域。斜侧根与石相接，前沿没有整条齐边，砂路无遮挡，枝梢不碰盖。

#### 6. 珊瑚礁 `reef` · 60% · C、D、G

[概念图](aquascape-review-2026-12-15/scenes/reef-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/reef-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/reef-side.jpg)

- **主视**　双礁与白砂水道位置接近。目标是两座宽底礁丘，洞口藏在下缘。实机两座拱门轮廓突出，珊瑚之间露出大片紫色岩面。
- **斜侧**　斜侧能看到拱脚前后的白砂空地，右礁尤其薄。左粉紫、右沙黄的配色分区已经成立。
- **动作**　右拱 `reef-7` 进深约 0.69，左拱约 1.01。先调 `reef-8`、`reef-9` 活石，给两脚前后补低坡，避开通道。附着高度由下方礁石决定，最后摆珊瑚覆盖拱肩，保留左粉紫、右沙黄和中央水道。先核验附录里的鱼体净空，再决定是否改拱形，避免进一步压低洞顶。
- **验收**　远看先认出两座礁丘，侧看有纵深。两洞仍贯通，珊瑚基部贴礁，白砂水道连通。另核实下文的钻洞净空风险。

#### 7. 灰色山脉 `ashy` · 55% · C、E

[概念图](aquascape-review-2026-12-15/scenes/ashy-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/ashy-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/ashy-side.jpg)

- **主视**　看右下树根到左上枝尖。目标的浅色粗枝跨过砂谷，实机深色主干更短、更直，左草与右根之间露出大片暗底。
- **斜侧**　斜侧可见白砂集中在前沿，树根周围以圆石和少量立石为主，根系包裹岩石的轮廓偏弱。
- **动作**　强化从右下到左上的浅色粗干，根爪抱住右侧岩体。让白砂从前沿向谷内收窄，用小范围过渡草衔接左岸。
- **验收**　主枝跨谷但保留枝间空隙。斜看根下没有架空，白砂能从前沿追到中景。

#### 8. 江南园林 `garden` · 50% · C、D、G

[概念图](aquascape-review-2026-12-15/scenes/garden-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/garden-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/garden-side.jpg)

- **主视**　看桥的两端。目标石阶向两边伸入草石，实机桥身短而陡，桥脚直接落在平砂上。远山变成几层平整剪影，太湖石难辨洞眼。
- **斜侧**　斜侧可见桥洞贯通，桥头没有顺势延伸的岸坡。背板只覆盖后墙，正面两侧较暗。
- **动作**　沿桥两端抬出缓坡，石阶伸入岸石和植被。调整太湖石朝向露出孔隙，分开远山明度与边缘软硬。
- **验收**　桥脚有承托，桥洞两侧可通行。主视能辨太湖石洞眼，斜侧远山收在背板内，桥仍是主体。

### 石景

#### 9. ADA 岩组 `iwagumi` · 72% · C、E

[概念图](aquascape-review-2026-12-15/scenes/iwagumi-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/iwagumi-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/iwagumi-side.jpg)

- **主视**　主石倾向、左右高低和砂谷都能对应。目标的副石低伏、横向伸进砂里，实机两岸都以尖立的深青石为主，白筋比断面更醒目。
- **斜侧**　换到斜侧，主石与砂路间仍有一片平整的黑土，过渡主要靠少量圆石。
- **动作**　保留主石倾向和砂谷宽窄。把部分副石放低、斜埋，断面顺着主石走向，用碎屑收掉主石与砂路之间的平直黑土边。
- **验收**　只有一块明确的主石。侧看副石有入砂深度，白筋不盖过石面转折，砂谷仍连续。

#### 10. 苔石山 `donha` · 75% · C、E

[概念图](aquascape-review-2026-12-15/scenes/donha-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/donha-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/donha-side.jpg)

- **主视**　主峰和右侧递降的山势清楚。目标有前后错开的崖壁和通向深处的碎石谷，实机岩峰连成一面，山脚的碎石集中在小块谷口。
- **斜侧**　从侧面看山体较集中，亮绿色苔团沿石顶分布，前景草带遮住两侧山脚。
- **动作**　保留偏左主峰和右侧递降山势，将次峰前后错开。碎岩从谷口延伸向内，苔斑沿裂隙聚散，降低局部前草。
- **验收**　正面可分出前后崖面和向内延伸的谷底。斜侧能看到两处山脚，峰顶没有连续一排亮绿圆点。

#### 11. 锦鲤石庭 `pond` · 63% · C、E

[概念图](aquascape-review-2026-12-15/scenes/pond-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/pond-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/pond-side.jpg)

- **主视**　左重右空的布局保留得好。目标主石厚重，周围有卧石和苔团，实机三块带白筋的窄立石较相似，右岸石群明显缩小。
- **斜侧**　斜看两组石头之间的游域很充足，底床亮粒分布均匀，左侧石根与草的衔接较短。
- **动作**　保留左重右空。主石拓宽基部，副石降低、横卧，右岸低石适度增重，让苔草穿插石脚。
- **验收**　左主石与陪石轮廓可区分，右岸有呼应。斜侧石脚入土，两组之间保留锦鲤转身空间。

### 草景

#### 12. 荷兰草缸 `planted` · 65% · E

[概念图](aquascape-review-2026-12-15/scenes/planted-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/planted-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/planted-side.jpg)

- **主视**　看左侧红草下方。目标从高草、红草到阴生阔叶逐层压低，实机前后两层之间露出一带深色底土，右岸几束直叶彼此分开。
- **斜侧**　从侧面能看见靠右玻璃还有一块裸土，前景草带与后面的高草各自成排。
- **动作**　保留左侧红草焦点。在红草下缘接入中等高度阔叶，右后草丛错开高低与前后，分段遮住裸土。
- **验收**　主视从后景高草经红草、阔叶过渡到前景。斜侧右玻璃旁不再出现连片裸土，保留局部透气空隙。

#### 13. 悠然 `yururi` · 58% · E、C

[概念图](aquascape-review-2026-12-15/scenes/yururi-target.jpg) · [实机主视](aquascape-review-2026-12-15/scenes/yururi-after.jpg) · [实机斜侧](aquascape-review-2026-12-15/scenes/yururi-side.jpg)

- **主视**　目标里细枝从右岸向左舒展，草冠顺坡过渡。实机橙草、绿草分成两块，前景亮绿草毯很齐，横枝被压缩到左侧。
- **斜侧**　斜侧能看到草丛有厚度，右后几株直立的顶梢和前排阔叶之间缺少中间层。
- **动作**　从右岸向左展开细枝，在橙绿交界补中层叶簇。前景草毯边缘随坡起伏，保留左低右高的趋势。
- **验收**　主视能跟随枝势读出坡向，橙绿之间有交错。侧面由后排顶梢到前排阔叶有中间层。

## 复现与验收流程

### 1. 先留可比较的基线

在仓库根目录运行以下命令。缺少依赖时先执行 `npm.cmd ci`。用 Vite 输出的地址打开独立浏览器环境，改前改后各用干净环境，防止已有场景副本遮住预设变化。

```powershell
git status --short --branch
git rev-parse --short HEAD
npm.cmd run dev -- --host 127.0.0.1
```

主对照采用 1200 × 675 视口，记录浏览器、GPU、设备像素比、实际绘制尺寸。设置 → 画面手动锁定极致 L0。自动模式下只调用 `qualityForce(0)` 仍可能再次变档。等待 `window.__aqReady === true`，在控制台执行以下示例。替换第一行即可切换其他预设。

```js
{
  const id = 'river'
  const d = window.__aqDebug
  d.clockAt(null)
  d.setNight(0)
  d.setWeather('sunny', 0)
  d.fixedStep(1 / 60)
  if (d.sceneId() === id) {
    const other = id === 'classic' ? 'reef' : 'classic'
    if (await d.switchScene(other) !== 'switched') throw Error('中转切景失败')
  }
  d.seed(40)
  const result = await d.switchScene(id)
  if (result !== 'switched' || d.sceneId() !== id) throw Error(result)
  console.log(d.sceneId(), d.quality(), d.sceneRT(), d.modelStatus())
}
```

- 等开场或切景运镜结束，欢迎提示消失、模型就绪、`turbidity()` 归零后再拍。保持界面显隐状态一致。种子和固定步长用于减小差异，不能重置已流逝的时间。动态现象用连续帧复核。
- 同一景保留主视、斜侧、俯视及问题局部，记录 `cameraObj.position.toArray()`、目标点、`cameraObj.fov`、`time()`、`quality()`、`perf()`。目标点从对应机位的 `tgt` 读取。带 `fit` 的机位保存实际相机位置。重放用 `look(pos, tgt)`，另核对 FOV，该调用只设置位置和目标点。避免手动拖动后丢失目标点。
- 对照 [调试入口](../src/debug.js)、[固定步长说明](回放与固定步长.md)及[切景实现](../src/scenes/scene-switch.js)。上例为接手操作说明，本轮仅核对接口，未在浏览器运行。

### 2. 定位单层效果

1. **布局**　先固定机位、水色、光照和画质，只换布局。对比 [sanitizeDoc](../src/scenes/scene-doc.js) 前后的物件数量、ID、位置、缩放和旋转，排查被裁掉、钳位或重名的物件。修改几何时核对 [物件范围](../src/scenes/item-reach.js)、[元数据](../src/scenes/item-meta.js)和[运行时](../src/scenes/scene-runtime.js)中的障碍与洞口。斜侧检查悬浮、穿玻璃、穿水线和倒木断根。
2. **水面**　按 [applyWaterMode](../src/main.js) 区分。自然水域使用网格水面，分别试 `reflect(false)` 与 `reflect(null)`、`shore(false)` 与 `shore(true)`，用 `reflectOn()` 确认反射是否实际启用。[极速 L6](../src/systems/reflect.js) 按设计关闭平面反射，该档检查水岸衔接和可读性。`shore` 只切换岸边物件，地形仍保留。玻璃缸在非编辑状态用 `water(false)` 回退到网格，再用 `water(true)` 恢复合成。每次只变一项，恢复后拍最终图。不要用玻璃缸合成开关判断自然水面效果。
3. **鱼与镜头**　同机位追踪鱼游过亮砂、岸影和暗礁的过程。重点检查 river、stream、reef 亮鱼是否脱离环境，outdoor 远景锦鲤是否难辨。分别用景深、辉光开关排查，避免凭单帧全局压暗鱼体。镜头任务单独比较原机位和新机位，检查窄屏裁切、侧玻璃、灯带与底床。

### 3. 完成条件与交付

- **画面**　对照逐景验收项，标明通过、未通过或未验证。样板先交改前、改后原机位图和斜侧图。共用渲染、材质或机位有变化时，复看全部 13 景的主视和斜侧。受影响场景补夜间 `setNight(1)`、均衡 L2 和极速 L6。自然水域补低视角。不要只交最有利角度。
- **运行**　验证切景往返、进入和退出编辑、选中并移动物件后撤销。连续观察鱼群绕障、钻洞、转向和草叶摆动，记录时长与触发次数，没触发的行为单列。检查控制台及 `renderAudit()` 的 `hits` 和 `badPrograms` 均为空。审计会额外渲染一帧，单独执行。
- **性能**　用 `window.__aqDebug.fixedStep(null)`、`window.__aqDebug.seed(null)` 恢复正常时间和随机源。同硬件、同机位、同锁定档位预热后，用相同采样时长记录真实帧间隔中位数和 P95。另取 `perf()` 的 calls、triangles、drawSize 及 `sceneRT()` 的尺寸与采样数。出现退化先复测并拆分原因，不能靠自动降档抵消。无头环境的数据仅供同环境比较。
- **工程**　接手实现后运行 `npm.cmd run check`，分别记录 lint、类型检查、测试和构建结果。不得沿用历史通过记录代替本次验证。
- **回交**　建议每个任务独立存放于 `docs/aquascape-review-v2/<任务编号>/`，文件名用 `<场景ID>-<视角>-<before或after>`。报告写明提交基准、改动文件、关联截图、验收结论、性能对照、未解决项及下一位负责人。已有图不覆盖。

## 附录 · 近期代码审查的独立待办

范围为 `16983f7..9c0b13e`。这些是前一轮代码或数值复核的发现，单独跟踪。不能据此断定它们造成了上面的构图差异。本轮均未修复。

| 等级 | 位置与复核条件 | 建议与验收 |
| --- | --- | --- |
| 中 | [钻洞筛选](../src/entities/fish/habits.js) 第 111 行、[鱼群模拟](../src/entities/fish/fish-sim.js) 第 286 行。右礁拱 `reef-7`，单条 `angel`，初始位置 (1.3, 1, 0.4)，速度 (0.1, 0, 0)，首帧前设置 `sim.thread[0] = { t: 0, mode: 0, side: 1, at: null }`，步长 1/60。第 375 帧鱼心至拱顶 0.089，小于规格半高 0.130 | 按沿途砂面、拱顶和实际体高判定可通行空间。覆盖大鱼绕行、小鱼穿行，并补实机近景。数值越界尚未确认可见穿模 |
| 中 | [近距对焦](../src/scene/water-pass.js) 第 495 行。焦距下限 0.2，普通机位可近至 0.08，户外为 0.15 | 复核最近距离对焦与识鱼拉焦。比较目标视深和实际焦平面，确认近看清晰且过渡稳定 |
| 中 | [自动画质](../src/systems/quality.js) 第 79 行。连续降档会覆盖前一档的冷却记录。前次模拟中原应等待 90 秒的档位约 59 秒就返回 | 分档保留冷却时间。用连续降档、恢复及再次失败的时间序列验证每档冷却，手动锁档单测另列 |
| 低 | [水草冒泡](../src/scenes/scene-runtime.js) 第 332 行。classic 在 L6 有 7 个采样点中的 3 个落在隐藏实例 | 按可见实例抽样并在变档后复核。检查 L0 → L6 → L0 的气泡起点始终有草 |
| 低 | [叶片珊瑚](../src/scenes/items/coral-forms.js) 第 61 行。空礁缸放置 `seed=1, x=-1.3, z=-0.4, s=1, rot=0`，几何最低 0.3991，周围砂面最高约 0.3814 | 补足附着基部或调整落点。分别在砂面和石面从侧下方复查约 0.018 场景单位的间隙 |
