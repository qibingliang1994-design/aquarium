# 测试清理记录 · 2026-12-26

基准为 `c561f9a`。审查窗口从 2026-11-26 10:37:26 到 2026-12-26 10:37:26 UTC。这个清单记录当次判断，不要求以后新增用例更新统计。

## 哪些测试拦过问题

10 个已合并 PR（#1–#8、#10、#11）当时都没有 PR 检查。原工作流只在推送到 main 或手动启动时运行。核对了 Actions 日志、PR 变更、两台开发机可访问的本项目代理记录，并用修复前实现回放。只把能对应到错误结果、破坏性变更或超出已有预算的断言标成 **good tests**。缺库、仅因新接口不存在而报错、单纯超时均不计入。

例如，#5 的珊瑚附着优化前一次提交要测 5,024,824 个三角形，测试要求小于 60,000。#4 的旧版弱网回访和 #10 的切景重建也能复现。表中短哈希指对应的修复或行为变更，月日指本地失败记录。代理对话和私有路径不入库。

- 基准有 983 条 Vitest 结果，包含一个 Python 发现入口。单列 122 个 Python 方法做审查，总计 1,105 项。实际执行次数和耗时不重复加 Python。
- 原始清单的最终分类为 **121 项 good tests、628 项 keep、71 项 trim、285 项 delete**。实删 280 条 JS 和 5 个 Python 方法，另将 14 项合入现有场景，新增 1 条绘图缓冲区重绘检查。最终是 690 条 Vitest 结果和 117 个 Python 方法，共 807 项，净减 298 项。
- 先锁定 119 项有失败证据的测试，3 个小模型分 9 组审查其余 986 项。首轮只删 10 项。第二轮同样分 9 组复审当时的 1,090 项，建议保留 936、精简 32、删除 122。逐条核对重叠覆盖、生产代码与反例后决定取舍。另用修复前的鱼群转向代码验证了两条预算失败，追加为 good tests。
- **未列出的文件和序号为 keep**。trim 包含部分精简和合并，delete 表示不再单独验证该样本或约束。已确认拦错的原始项优先列为 good tests。JS 序号按基准带扫描资产的 Vitest JSON 中每个文件的 `assertionResults` 顺序从 1 起，Python 按基准源码顺序。整份删除的文件链接到原版，其余链接到当前版本。
- 原 desktop-fish 的第 7–8 条移至 [扫描场景](../../tests/desktop-fish-scan.test.js)，第 9–16 条移至 [编辑场景](../../tests/desktop-fish-edit.test.js)。钻拱默认从 3,600 步缩到 1,200 步，完整模式仍跑 3,600 步。物种、额外种子和机位改为抽样后，只影响未抽中组合的问题可能漏检。轨迹文件和保留的断言阈值未改。

| 基准文件 | good tests | trim | delete | 反例或取舍依据 |
| --- | --- | --- | --- | --- |
| [test_fishslice.py](../../desktop/tools/test_fishslice.py) | 15 | — | — | 鱼鳍边缘的时间历史不能抖动。`363b487` |
| [test_flicker.py](../../desktop/tools/test_flicker.py) | — | 10 | 11 | 保留非均匀边缘块的六个均值，删除快检场景名单的副本。 |
| [test_tools.py](../../desktop/tools/test_tools.py) | 7, 9, 35, 44, 47, 49, 60 | 11, 12, 43 | 15, 22 | 单样本签收、躯干图恢复、错配豁免、鳍条覆盖、反光阈值、色度权重、跨目录锁。精简最近点对照，原片缺失也测缓存。12-19、12-18、`14643e2` |
| [test_visual_workflow.py](../../desktop/tools/test_visual_workflow.py) | — | — | 1, 4 | 保留真实检索和红色色相跨零点比较，删除条目数快照及单点算例。 |
| [aquascape-v3](../../tests/aquascape-v3.test.js) | — | 5 | 4 | 太湖石三份网格共 5,808 条射线，首个实心面和原版逐点一致。删除默认参数自比。 |
| [aquascape](../../tests/aquascape.test.js) | — | 2 | 1, 6–9 | 去掉预设身份表和四种物件的 32 次重复构建。保留慢件池冷建对照、岸域和游域。落点并入 scenes。 |
| [arrival](../../tests/arrival.test.js) | 2, 3, 5 | — | — | 两次写盘之间中断或只读重开，仍最多领一次鱼。`27bcac3`、`21726b6` |
| [backup-import](../../tests/backup-import.test.js) | 1, 3 | — | — | 写入途中的常规存档会覆盖导入值。`c55dac6` |
| [backup](../../tests/backup.test.js) | — | — | 2 | 保留导出导入和写失败回滚，去掉空存储的枚举。 |
| [bed](../../tests/bed.test.js) | — | — | 1, 2 | 保留真实变形、射线和接地，去掉固定坐标处的美术高度。 |
| [body-axis](../../tests/body-axis.test.js) | — | — | 1 | 保留眼部定向和非默认上轴，去掉斜放椭球的重复样本。 |
| [camera-drift](../../tests/camera-drift.test.js) | — | — | 1 | 起漂和归零已在中断、释放运镜时检查。 |
| [care](../../tests/care.test.js) | — | — | 1, 7, 8, 20 | 保留实际摄食、成长、读档和跨日行为，删除文案和默认值快照。 |
| [catalog](../../tests/catalog.test.js) | — | 2, 5, 9, 10, 12 | 3, 4, 6, 11, 13 | 保留物种顺序、模型格式和来源登记，移除导出身份、退役清单和替身自测。 |
| [caustics-gen](../../tests/caustics-gen.test.js) | — | — | 1 | 周期、相位、波数互斥和边界仍有约束，去掉同种子自比。 |
| [coral-perch](../../tests/coral-perch.test.js) | — | 3 | 2 | 每种珊瑚建一次，量坐标和占地，另有真实宿主的射线对照。 |
| [daynight](../../tests/daynight.test.js) | 1 | — | 2 | 夜晚背景和远山仍在发光。`c2b4d9f` |
| [desktop-coarse](../../tests/desktop-coarse.test.js) | 2 | — | 3 | 简化网格留下 28 条未配对边。`bcc3230` |
| [desktop-editor](../../tests/desktop-editor.test.js) | — | — | 2, 3 | 反投影保留正面、上方和实际拾取，删除左右镜像机位。 |
| [desktop-fin-fold](../../tests/desktop-fin-fold.test.js) | 1–4, 8, 9 | — | — | 马夫鱼鳍根反向、熊猫鼠鼻孔越线、真实模型换气和贴壁、嘴槽反向边。12-19、12-18 |
| [desktop-fish-escape](../../tests/desktop-fish-escape.test.js) | 1, 2 | — | — | 窄缝和顶墙时的恢复。12-19 |
| [desktop-fish-real](../../tests/desktop-fish-real.test.js) | 2, 3, 8–10, 22, 23, 46, 47, 49 | 24, 26, 32 | 6, 11, 13–15, 17, 25, 27–31, 33–37, 40, 42–45 | 头尾振幅与相位、换气翻身、图集尺寸和触丝避障。去掉逐缸鱼单副本，混养抽查 classic、reef、garden。12-21、12-18、12-19 |
| [desktop-fish](../../tests/desktop-fish.test.js) | 3, 7, 8 | 4–6, 9, 12, 13 | — | 距离高估和两组扫描穿模。静态索引共享，移石时验证裁判先报穿模再归零。12-16 |
| [desktop-glass](../../tests/desktop-glass.test.js) | — | — | 4, 5 | 从动画起止、时间步和无效输入检验形变，删除固定中间值。 |
| [desktop-helm](../../tests/desktop-helm.test.js) | 6, 7 | — | 9, 11–13 | 两组鱼在修复前每条每分钟摇头 5.19、5.29 次，均超出 < 3 的预算。保留两组，另取一种鱼查爆发与滑行。`69ce328` |
| [desktop-images](../../tests/desktop-images.test.js) | 1 | — | 3 | 实例代理多填矩阵。12-24 |
| [desktop-light-rig](../../tests/desktop-light-rig.test.js) | 1 | — | 2, 3, 10, 14 | 日光曝光和室内光不一致。`6e4faea` |
| [desktop-light](../../tests/desktop-light.test.js) | 7, 8, 10, 19 | 16 | 2, 6, 9, 12, 17, 18, 26, 27, 34 | 光周期和曝光回归。删去同参重算和已撤销的 tweaks，保留当前值往返。`6e4faea` |
| [desktop-lotus](../../tests/desktop-lotus.test.js) | — | 8, 11 | 4, 6, 9, 12 | 用沿程水深和可达性替代最深点，删除着色器子串和同参自比。 |
| [desktop-optics](../../tests/desktop-optics.test.js) | — | — | 2 | 多角度求解和拾取回投覆盖正视算例。 |
| [desktop-outdoor](../../tests/desktop-outdoor.test.js) | — | — | 3 | 按真实岸石的间隙与位置检验轮廓，去掉独立点数检查。 |
| [desktop-pellet-contact](../../tests/desktop-pellet-contact.test.js) | 5, 8, 9 | — | 2, 13 | 头尾分离不足、饵料离嘴仍消失、吞咽偏移。12-21、`c868bdc`、12-20 |
| [desktop-photometry](../../tests/desktop-photometry.test.js) | — | — | 6 | 保留光强线性和总通量，删除代入常数的乘法。 |
| [desktop-pin](../../tests/desktop-pin.test.js) | 1, 2 | — | — | 移动定姿时鱼尾漂移。`c561f9a`、12-26 |
| [desktop-plant-edit](../../tests/desktop-plant-edit.test.js) | 2, 3 | — | — | 拖放后受压植株未移除，重载和现场不同。12-18 |
| [desktop-plant-velocity](../../tests/desktop-plant-velocity.test.js) | 1–3 | — | — | 阔叶、针草和软珊瑚的前后帧变换。12-18 |
| [desktop-play](../../tests/desktop-play.test.js) | — | 1 | — | 按实际鱼种查图鉴，去掉固定总数和单位常量。 |
| [desktop-pursuit](../../tests/desktop-pursuit.test.js) | — | 4 | 7 | 保留可食与不可食的行为对照，去掉数组身份和重复轨迹。 |
| [desktop-render](../../tests/desktop-render.test.js) | 1, 2, 4 | — | — | 撒食回放、两帧焦散配对和慢移采样刷新。12-18、12-19 |
| [desktop-rewind](../../tests/desktop-rewind.test.js) | — | 3 | 1, 2 | 用三个真实物种回放，移除人工回滚和无效物种过滤。 |
| [desktop-river](../../tests/desktop-river.test.js) | — | — | 7 | 保留真石水线、尾流和水中运动，去掉着色器表长度。 |
| [desktop-scene](../../tests/desktop-scene.test.js) | 2, 17, 26, 35 | 12 | 5–10, 14–16, 18–25, 27–31 | 水草遮挡漏判、两缸石头埋深、自相关过高。地形集中查 reef、donha、pond，礁缸必须有大石。12-18、12-16 |
| [desktop-stream](../../tests/desktop-stream.test.js) | — | 7 | — | 保留泡沫范围、接缝和顶流行为，去掉导出类型检查。 |
| [desktop-tempo](../../tests/desktop-tempo.test.js) | — | — | 1, 2, 7, 9 | 保留群游、受惊及趴底行为，删除内部振荡器抽查和无样本断言，见下文。 |
| [desktop-tools](../../tests/desktop-tools.test.js) | — | 15 | — | 保留 Python 发现入口和资产边界，去掉珊瑚只在一个预设的名单约束。 |
| [desktop-trajectory-compat](../../tests/desktop-trajectory-compat.test.js) | 1, 2 | — | — | 海葵高度和小丑鱼转向出现末位偏差。12-18 |
| [ecology](../../tests/ecology.test.js) | — | — | 2, 4–16 | 删掉逐缸提示快照，保留混养冲突、无冲突和捕食体长边界。 |
| [edit-session](../../tests/edit-session.test.js) | — | — | 1 | 用预览、保存和放弃路径检验原件，去掉克隆身份。 |
| [feeder](../../tests/feeder.test.js) | — | — | 1 | 删除硬编码的投放粒数和回调次数，保留运动与消费幂等。 |
| [fish-parts](../../tests/fish-parts.test.js) | 1, 5–8 | — | 4 | 读取同一像素多次、鳍图集串色、熊猫鼠鳍根断裂和照片残鳍。12-24、`49aba0c`、`eba9466`、`52df125`、`7c53e46`、`e3ecbb4` |
| [fish-pose](../../tests/fish-pose.test.js) | — | — | 1 | 用真实重建、共享骨骼和切换动画检测结果，删除帧布局索引。 |
| [fish-runtime](../../tests/fish-runtime.test.js) | 5, 7–9 | — | 2 | 换装、撤销减鱼和只读窗口成长值丢失。`4b42bc0`、`719c907` |
| [fish-sim](../../tests/fish-sim.test.js) | 1 | 2, 3 | — | 吸附加速度从上一轮泄漏。把满员边界放进无渲染场景，去掉私有向量身份。`dea42cb`、12-18 |
| [frame-clock](../../tests/frame-clock.test.js) | — | — | 2, 3 | 保留空转恢复、暂停、前后台切换和固定步长，删除计数算例。 |
| [gtao](../../tests/gtao.test.js) | — | — | 1, 3 | 删除测试内部的矩阵推导和档位表，保留实际像素半径和后期链。 |
| [habits](../../tests/habits.test.js) | — | — | 1 | 实际吸附和脱离已走过取点路径。 |
| [identity](../../tests/identity.test.js) | — | — | 1, 2, 6 | 保留满群重名冲突及分档边界，删除两尾鱼恰好不同名和文案快照。 |
| [import-cycles](../../tests/import-cycles.test.js) | 1 | — | — | 模块之间的静态循环。`58758b4` |
| [item-batch](../../tests/item-batch.test.js) | 9 | — | 1, 2, 5, 8 | 重复复制共享几何。12-24 |
| [item-pool](../../tests/item-pool.test.js) | 1, 2, 5 | 3, 6 | 8 | 切回重建、复用后几何改变、重复件撤销。合并跨画质对照，核对每份资源释放和真实淘汰。`e2eab0a` |
| [item-reach](../../tests/item-reach.test.js) | — | — | 5 | 去掉对称钳制算例，保留越界、不对称和超宽物件。 |
| [light-timer](../../tests/light-timer.test.js) | — | — | 2, 4, 6 | 日出、日落及跨午夜已经包含全亮全暗，删去平稳段重复采样。 |
| [lure](../../tests/lure.test.js) | — | 1, 2 | 4 | 同一次求力核对吸引与环绕，保留距离、零距离、外圈和强弱梯度。 |
| [media-queue](../../tests/media-queue.test.js) | 7 | — | 4 | 小样失败后错误优先加载锦鲤原件。12-25 |
| [moss-shell](../../tests/moss-shell.test.js) | — | — | 1 | 保留实际换档与共享材质，删除密度比例和档位常量。 |
| [pearling](../../tests/pearling.test.js) | — | — | 2 | 保留昼夜、回收、清空行为，去掉空循环不抛错。 |
| [perch-ray](../../tests/perch-ray.test.js) | 3, 9 | — | — | NaN 命中导致坐标无效，拖动提交曾测 5,024,824 个三角形，预算小于 60,000。12-25、`0e20383` |
| [photo-gait](../../tests/photo-gait.test.js) | — | — | 2, 8 | 直接查摆幅、频率上限和实例属性，删除偏好表和相位反推。 |
| [plant-hd](../../tests/plant-hd.test.js) | — | 1, 4, 6, 7, 10, 12, 14, 17, 19, 20, 23, 25 | 2, 3, 5, 8, 9, 11, 15, 16, 18, 21, 22, 24, 27 | 12 种配方按 6 种形态取代表，各档共用一份几何核对法线、面数和轮廓。最低档逐预设查总预算。 |
| [post-chain](../../tests/post-chain.test.js) | 1, 2, 11, 12 | 4 | — | 编译丢失光照、异常恢复时目标和机位残留。材质改为跨帧对照。12-24 |
| [quality](../../tests/quality.test.js) | — | 14 | 2, 6, 11, 13, 15, 18, 19 | 保留实际降档、恢复、冷却、边界和回调，去掉档位快照与重复等待。 |
| [readonly-version](../../tests/readonly-version.test.js) | 1 | — | — | 遇到更高版本的场景存档仍写入饲养数据。`2d814dc` |
| [readonly](../../tests/readonly.test.js) | 1 | — | — | 只读窗口仍落盘。`c55dac6` |
| [reef-arch](../../tests/reef-arch.test.js) | — | 1 | 2–5 | 保留种子 1 的网格、射线、避障和预算，去掉额外三组种子与同参自比。 |
| [reflect](../../tests/reflect.test.js) | — | — | 1 | 检查实际倒影和天气亮度，移除档位数组快照。 |
| [render-gate](../../tests/render-gate.test.js) | — | 46, 51 | 1, 2, 9, 13, 16–18, 21, 22, 24–28, 33, 34, 36–39, 41, 42, 44, 45, 53, 54, 56, 58, 60 | 逐属性枚举改为按输入类型取代表，保留两种清空缓冲区的重绘、静止和暂停恢复。 |
| [render-sort](../../tests/render-sort.test.js) | — | 2 | 3 | 用尚未编译的材质检查实际排序，去掉仅要求不抛错的用例。 |
| [resource-lifetime](../../tests/resource-lifetime.test.js) | 1–4, 6 | — | — | 零亮度重开、缩略图机位、距离场并发与释放、压缩临时缓冲分配了 6 次而非 3 次。`f9de96c`、12-24 |
| [root-wood](../../tests/root-wood.test.js) | 1, 4 | — | — | 23,162 面超出 23,000 面上限，缝两侧法线差 38°。复用第 8 号种子的已有构建。12-25、12-16 |
| [samples](../../tests/samples.test.js) | — | 1 | 4–6, 8–18, 20 | 18 种鱼模按图集布局选 3 种完整解码。全量保留文件、原件哈希与首帧预算检查。 |
| [scene-switch](../../tests/scene-switch.test.js) | 2, 3, 6 | — | 1 | 活动场景写盘失败和同步编译抛错锁住后续切换。`4f4bd02`、`f9de96c`、12-24 |
| [scenes](../../tests/scenes.test.js) | 9, 30, 35 | 1, 5, 8, 11, 12, 17, 23, 24 | 3, 10, 13–16, 18–22, 25, 27, 28, 47 | 重复 ID、旧预设覆盖、缩略图回滚。预设清洗按四种环境取样，局部种子移至 time-random。12-20、12-15、12-24 |
| [school-trajectory](../../tests/school-trajectory.test.js) | 1, 4 | 2, 3 | — | 吸附行为曾从第 564 步偏离。晚绑定并入逐步回放，另核原生采样、随机扰动和不同种子。12-18 |
| [shader-anchors](../../tests/shader-anchors.test.js) | 3 | — | 1, 2 | 皮革珊瑚透射注入覆盖摆动。`dea42cb` |
| [shell-lod](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/shell-lod.test.js) | — | — | 1 | 移除密度档位数组的副本，实际外壳材质和场景仍有集成检查。 |
| [shore-lod](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/shore-lod.test.js) | — | — | 1–4 | 去掉质量映射表与下标快照，保留真实切档、面数与复用检查。 |
| [sky](../../tests/sky.test.js) | 6 | — | 1–3 | 切换场景后仍用室内环境光。`f72b4d3` |
| [static-merge](../../tests/static-merge.test.js) | — | — | 1 | 带父级变换的合并和混合索引已覆盖平铺正例。 |
| [steering](../../tests/steering.test.js) | — | — | 4, 5, 7, 9, 10, 12, 15, 16, 21 | 用网格对照、垂直分离及完整轨迹替代双鱼算例与内部曲线抽查。 |
| [surface-tex](../../tests/surface-tex.test.js) | 1, 7, 9, 13 | — | — | 后台解码位图、旧浏览器回退、回调抛错时重复下载。`f21c18e` |
| [sw-cache](../../tests/sw-cache.test.js) | 1, 2, 5–9, 12–15 | 10, 11, 16 | — | 跨安装误删、错误升级和弱网白屏。虚拟时钟直接运行生产版时限。`70f2aa8`、12-24、`8ee0b31` |
| [tank-bounds](../../tests/tank-bounds.test.js) | — | — | 1–5, 7 | 保留游域整圈采样、真实摆放和鱼群轨迹，去掉常量、引用和四角抽查。 |
| [thread-habit](../../tests/thread-habit.test.js) | — | — | 4 | 伪随机序列八个时刻恰好不同，不能证明实际钻洞。 |
| [time-random](../../tests/time-random.test.js) | — | 6 | 1, 4 | 保留固定步长、模拟时钟和局部种子隔离，去掉两点相减、重导出和替身返回值。 |
| [toolchain](../../tests/toolchain.test.js) | 1, 3 | — | 2 | Node 版本和 Vitest 要求不符。`58758b4` |
| [translucency](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/translucency.test.js) | — | — | 1, 2 | 去掉对 Three.js 内置片段的计数，应用材质注入由 shader-anchors 覆盖。 |
| [turbidity](../../tests/turbidity.test.js) | — | — | 1, 3 | 保留真实扰动、叠加和恢复，删除初值和重复衰减抽样。 |
| [utils](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/utils.test.js) | — | — | 1–6 | 去掉初等算例，运动和地形仍经过实际函数，噪声有独立实现的逐点对照。 |
| [weather](../../tests/weather.test.js) | — | — | 1, 5, 11 | 保留降雨、复原、零强度及坏输入，去掉晴天与画质表快照。 |
| [wood-geo](../../tests/wood-geo.test.js) | — | 6, 7 | 1, 8 | 删除属性名和重复种子，保留实测面数、高度、接缝和有限性。 |

## 复查和边界

在同一台 Apple Silicon Mac 上用 Node 24.12.0、npm 11.6.2、Vitest 5.0.5、系统 Python 3.9.6 和同一份桌面资产，逐轮串行执行以下命令。每次输出到不同文件，外层 `time` 统计 npm 启动到退出。基准保留非零退出码，按文件和完整标题核对每轮的结果。

```sh
/usr/bin/time -p npm test -- --reporter=default --reporter=json --outputFile.json=/tmp/aquarium-run.json
```

| 本机 | 用例 | 10 轮总计 | 单轮中位数 | 结果有变化的用例 |
| --- | --- | ---: | ---: | ---: |
| 原版 | 983 | 264.39 s | 26.385 s | 0 |
| 原版空闲复核 | 983 | 268.86 s | 26.955 s | 0 |
| 首轮清理 | 968 | 203.14 s | 20.380 s | 0 |
| 最终版 | 690 | 167.62 s | 16.875 s | 0 |

两组基准每轮都有两条相同的 ARM64 轨迹失败。清理后每轮全部通过。初始基准有系统后台活动，因此又用基准提交的隔离副本和原始锁文件安装依赖，每轮先看负载与限频，再测 10 次。两组数据分开列出，前后均未开启重试。最终版另装完整 Python 依赖验证，116 项通过，仅 Windows 的 mbcs 检查不适用。去掉本机未入库资产的副本有 678 项通过、11 项按原条件跳过。

在隔离副本中每次只引入一个错误，11 项都在对应断言处失败，恢复后通过。包括旧版重复 ID 分配、跨缸共用加速度、每帧清零习性力、两项弱网时限扩大十倍、漏报绘图缓冲区重设、失去盘旋力、穿模漏计、水草不降档、满员仍入缸和漏报读写冲突。每帧清零习性力能复现第 564 步的首次偏离。

历史 Actions 一共 26 次，19 次成功、4 次被后续推送取消、3 次失败。成功的端到端中位数为 121 秒（含发布）。排除取消后，环境或超时问题共 3/22（13.6%）。当时没有 PR 检查，无法据此估计 PR 的随机失败率。

- [太湖石超时](https://github.com/qibingliang1994-design/aquarium/actions/runs/50031132272/job/154228865083)占 1/22，约 4.5%。没有同一提交重跑转绿的记录，不能确认是随机失败。
- 两次缺少 numpy 占 2/22，约 9.1%，见[第一次](https://github.com/qibingliang1994-design/aquarium/actions/runs/50945657378/job/157272329568)和[第二次](https://github.com/qibingliang1994-design/aquarium/actions/runs/51076961248/job/157711798547)。这是可复现的环境故障。历史上的这两类问题已有修复，本次保留原有时限，补查部分安装依赖的情况。

低速转向另有待查现象。对基准的 `desktop-tempo` 运行 `npm test -- tests/desktop-tempo.test.js -t 几乎停住 --expect.requireAssertions` 可复现空用例。种子 40、两条青麒麟、60 秒只得到 22 个样本，原逻辑要求超过 30 个才断言。仅将这条用例的时长改为 120 秒，并将条件改为显式样本量断言，130 个样本的 95 分位转速为 1.342 rad/s，高于原值 1.2。扩展实验单独记录，未改鱼的参数或调整上限。
