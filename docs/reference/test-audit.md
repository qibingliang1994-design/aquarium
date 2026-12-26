# 测试清理记录 · 2026-12-26

基准为 `c561f9a`。审查窗口从 2026-11-26 10:37:26 到 2026-12-26 10:37:26 UTC。这个清单记录当次判断，不要求以后新增用例更新统计。

## 哪些测试拦过问题

10 个已合并 PR（#1–#8、#10、#11）当时都没有 PR 检查。原工作流只在推送到 main 或手动启动时运行。核对了 Actions 日志、PR 变更、两台开发机可访问的本项目代理记录，并用修复前实现回放。只把能对应到错误结果、破坏性变更或超出已有预算的断言标成 **good tests**。缺库、仅因新接口不存在而报错、单纯超时均不计入。

例如，#5 的珊瑚附着优化前一次提交要测 5,024,824 个三角形，测试要求小于 60,000。#4 的旧版弱网回访和 #10 的切景重建也能复现。表中短哈希指对应的修复或行为变更，月日指本地失败记录。代理对话和私有路径不入库。

- 基准有 983 条 Vitest 结果，包含一个 Python 发现入口。单列 122 个 Python 方法做审查，总计 1,105 项。实际执行次数和耗时不重复加 Python。
- 最终有 **455 条 Vitest 结果和 95 个 Python 方法，共 550 项**，比原版少 555 项（50.2%）。其中直接删除 485 条 JS 和 22 个 Python 方法，49 项并入仍保留的场景，新增 1 条绘图缓冲区重绘回归测试。合并和删除按原始项的最终去向计数。
- 1,105 个原始项中，**121 项 good tests、356 项 keep、121 项 trim、507 项 delete**。先锁定 119 个有失败证据的原始项，三个轻量代理分九组筛查剩余 986 项。首轮删除 10 项。复现两组鱼群转向超限后，再补入 2 个 good tests。
- 第二轮复核 1,090 项后剩 807 项。第三轮按同样的九组审查这 807 项，建议保留 417、精简 200、删除 190。逐项核对实现和反例后，实际删除 219 项、合并 38 项。前两轮合并过的四组水草样本也随承接用例一同删除。随后补回低速转向检查，将受惊反应并入巡游场景，总数仍为 550 项。
- **未列出的文件和序号为 keep**。trim 包含简化样本、合并和共同场景中的验证。delete 表示该样本或约束不再单独验证。确认拦截过问题的原始项优先标记为 good tests。JS 序号按基准带扫描资产的 Vitest JSON 中每个文件的 `assertionResults` 顺序从 1 起，Python 按基准源码顺序。已删除的文件链接到原版，其他文件链接到当前版本。
- 原 desktop-fish 第 7、8 项移到[扫描场景](../../tests/desktop-fish-scan.test.js)，第 9–16 项保留的部分移到[编辑场景](../../tests/desktop-fish-edit.test.js)。钻拱默认从 3,600 步减为 1,200 步，完整模式跑 3,600 步。溪流保留 40 秒鱼群实游，小河不再独立验证换站后的逐鱼距离。物种、图集、预设、种子和机位缩为抽查后，未选中组合的专有问题可能漏检。未放宽保留项的阈值，轨迹文件不变。

| 基准文件 | good tests | trim | delete | 反例或取舍依据 |
| --- | --- | --- | --- | --- |
| [test_finoptics.py](../../desktop/tools/test_finoptics.py) | — | 6, 7 | — | 尾鳍反例保留带噪的无鳍条图，判定和具体错误项都要拒绝。 |
| [test_fishslice.py](../../desktop/tools/test_fishslice.py) | 15 | — | 1, 4, 7, 8, 10, 13 | 鳍膜边缘历史曾被误判。保留历史回归、缺样与阈值反例，削减合成色块和轮廓抽样。`363b487` |
| [test_flicker.py](../../desktop/tools/test_flicker.py) | — | — | 6, 10, 11 | 保留局部闪烁、遮挡、采样、缓存错键和运动变化反例，移除旧缓存键文件表及边块算例。 |
| [test_tools.py](../../desktop/tools/test_tools.py) | 7, 9, 35, 44, 47, 49, 60 | 11, 12, 16, 29, 37, 43, 59, 62–64 | 13, 15, 22, 39, 53, 58 | 单样本误签、躯干图恢复、错配豁免、鳍条覆盖、反光阈值、色度权重、跨目录锁。去掉豁免表副本，保留证据文件和越界判定。12-19、12-18、`14643e2` |
| [test_visual_workflow.py](../../desktop/tools/test_visual_workflow.py) | — | — | 1, 2, 4, 5, 9–11 | 去掉检索排名、标签亮点计数与重复出图。保留色相跨零、MP4 静帧、矩阵、局部修补及前后对照。 |
| [aquascape-v3](../../tests/aquascape-v3.test.js) | — | 5 | 3, 4 | 三块太湖石共 5,808 条射线，检查正面通透面积。去掉指定主木的构图抽样和默认参数自比。 |
| [aquascape](../../tests/aquascape.test.js) | — | 2 | 1, 4–10, 12 | 落点并入预设清洗。保留独立岸域、外扩后的整圈池塘和钻洞净空，去掉 32 次重复构建及固定构图。 |
| [arrival](../../tests/arrival.test.js) | 2, 3, 5 | — | 6 | 两次写盘之间中断或只读重开，仍最多领一次鱼。`27bcac3`、`21726b6` |
| [art-geometry](../../tests/art-geometry.test.js) | — | — | 3 | 保留水草 UV 与苔球闭合，删除树冠枝梢的美术坐标约束。 |
| [backup-import](../../tests/backup-import.test.js) | 1, 3 | — | — | 写入途中的常规存档会覆盖导入值。`c55dac6` |
| [backup](../../tests/backup.test.js) | — | 1, 3, 5, 6 | 2 | 导出时隔离外部键，导入时过滤非法值，替换旧键并保留其他应用。写失败另查回滚。 |
| [bed](../../tests/bed.test.js) | — | — | 1, 2, 5, 6 | 保留真实变形、射线和接地，去掉固定坐标处的美术高度。 |
| [body-axis](../../tests/body-axis.test.js) | — | — | 1, 3 | 保留眼部定向，去掉备用上轴和斜放椭球样本。 |
| [camera-drift](../../tests/camera-drift.test.js) | — | 2, 3 | 1, 4 | 把锁定、关闭、恢复和中断放进一个连续操作，删除 120 秒振幅抽样。 |
| [care](../../tests/care.test.js) | — | 3, 5, 10, 11, 13, 18 | 1, 2, 7, 8, 12, 14, 20 | 在读档、到缸喂食与亲密度领取中查零值、扩容、持久化。去掉默认值、倍率和文案快照。 |
| [catalog](../../tests/catalog.test.js) | — | 1, 2, 9, 10, 12 | 3–6, 11, 13 | 保留存档物种顺序、各表对应、GLB 结构与来源。迟到的成功和失败模型同批验证。 |
| [caustics-gen](../../tests/caustics-gen.test.js) | — | 5, 6 | 1, 3, 4, 7, 8 | 保留波面无缝及长时间下的漂移梯度，去掉波数表、网格余量与着色器正则。 |
| [coral-perch](../../tests/coral-perch.test.js) | — | — | 2, 3 | 保留附着字段清洗，宿主射线另有实景对照。移除固定种子的半径样例。 |
| [daynight](../../tests/daynight.test.js) | 1 | 3, 6–8 | 2, 4 | 夜晚背景和远山仍发光。缸灯调光同时检查环境光，太阳阴影对比复用同一场景。`c2b4d9f` |
| [desktop-coarse](../../tests/desktop-coarse.test.js) | 2 | — | 3 | 简化网格留下 28 条未配对边。`bcc3230` |
| [desktop-editor](../../tests/desktop-editor.test.js) | — | 1 | 2–4, 6, 7, 10, 12, 15 | 拾取只抽查正面，保留跨口限位、贴壁缩放、编辑撤销、放弃与存档往返。 |
| [desktop-fin-fold](../../tests/desktop-fin-fold.test.js) | 1–4, 8, 9 | — | — | 马夫鱼鳍根反向、熊猫鼠鼻孔越线、真实模型换气和贴壁、嘴槽反向边。12-19、12-18 |
| [desktop-fish-escape](../../tests/desktop-fish-escape.test.js) | 1, 2 | — | 3 | 窄缝和顶墙时的恢复。12-19 |
| [desktop-fish-real](../../tests/desktop-fish-real.test.js) | 2, 3, 8–10, 22, 23, 46, 47, 49 | 26 | 1, 4, 6, 11–15, 17–20, 24, 25, 27–37, 39–45, 50 | 头尾振幅与相位、换气翻身、图集尺寸和触丝避障。混养水温与尺寸抽查 reef，巡游摆幅取锦鲤。12-21、12-18、12-19 |
| [desktop-fish](../../tests/desktop-fish.test.js) | 3, 7, 8 | 4–6, 9, 12 | 10, 13, 14 | 距离高估和两组实景穿模。移石先检出再恢复。删除额外地形采样、单一大缸受惊和海葵搬家长跑。 |
| [desktop-glass](../../tests/desktop-glass.test.js) | — | 6, 7 | 2–5 | 保留不同帧率下的收敛，用一次绘制流程检查零尺寸、数量溢出和清空。 |
| [desktop-helm](../../tests/desktop-helm.test.js) | 6, 7 | — | 1, 3, 8, 9, 11–15, 17 | 修复前两组鱼每条每分钟摇头 5.19 和 5.29 次，均超出小于 3 次的预算。两组都保留，躯干弯曲传导抽查灯鱼。`69ce328` |
| [desktop-images](../../tests/desktop-images.test.js) | 1 | — | 3, 4 | 实例代理多填矩阵。12-24 |
| [desktop-light-rig](../../tests/desktop-light-rig.test.js) | 1 | — | 2–4, 6, 7, 9–14, 17 | 日光曝光和室内光不一致。`6e4faea` |
| [desktop-light](../../tests/desktop-light.test.js) | 7, 8, 10, 19 | 16 | 1, 2, 4, 6, 9, 12, 13, 17, 18, 20, 21, 23, 26, 27, 29, 31, 33, 34 | 光周期和曝光回归。删除旧功能检查与重复切换，保留坏档回退、调光打断、背光独立和睡眠。`6e4faea` |
| [desktop-lotus](../../tests/desktop-lotus.test.js) | — | 11 | 2–4, 6, 8, 9, 12, 14 | 用沿程水深和可达性替代最深点，删除着色器子串和同参自比。 |
| [desktop-optics](../../tests/desktop-optics.test.js) | — | — | 2–4 | 保留掠射精度和机位入射面判定。正面回投另由编辑器实际拾取验证。 |
| [desktop-outdoor](../../tests/desktop-outdoor.test.js) | — | — | 1, 3, 5, 6 | 按真实岸石的间隙与位置检验轮廓，去掉独立点数检查。 |
| [desktop-pellet-contact](../../tests/desktop-pellet-contact.test.js) | 5, 8, 9 | — | 2, 4, 6, 7, 10, 12, 13, 15 | 头尾分离不足、饵料离嘴仍消失、吞咽偏移。投喂全程只查小浮料。12-21、`c868bdc`、12-20 |
| [desktop-photometry](../../tests/desktop-photometry.test.js) | — | — | 1, 4, 6 | 保留入缸光通量上限、光强线性和关灯读数，删除灯具和滤片样例。 |
| [desktop-pin](../../tests/desktop-pin.test.js) | 1, 2 | — | — | 移动定姿时鱼尾漂移。`c561f9a`、12-26 |
| [desktop-plant-edit](../../tests/desktop-plant-edit.test.js) | 2, 3 | — | 5, 6 | 拖放后受压植株未移除，重载和现场不同。12-18 |
| [desktop-plant-velocity](../../tests/desktop-plant-velocity.test.js) | 1–3 | — | — | 阔叶、针草和软珊瑚的前后帧变换。12-18 |
| [desktop-play](../../tests/desktop-play.test.js) | — | — | 1, 2, 6, 8 | 删去图鉴字段、面板坐标与短音样本。保留选中、遮挡、敲击、循环水声和拍照边界。 |
| [desktop-pursuit](../../tests/desktop-pursuit.test.js) | — | 4 | 1, 2, 7 | 保留可食与不可食的行为对照，去掉数组身份和重复轨迹。 |
| [desktop-render](../../tests/desktop-render.test.js) | 1, 2, 4 | — | 3 | 撒食回放、两帧焦散配对和慢移采样刷新。12-18、12-19 |
| [desktop-rewind](../../tests/desktop-rewind.test.js) | — | 3 | 1, 2 | 用三个真实物种回放，移除人工回滚和无效物种过滤。 |
| [desktop-river](../../tests/desktop-river.test.js) | — | 4, 10 | 2, 7, 8 | 保留水线、尾流、落叶及流速上限。删除小河独立的 40 秒鱼群长跑，换站距离不再逐鱼检查。 |
| [desktop-scene](../../tests/desktop-scene.test.js) | 2, 17, 26, 35 | 12 | 4–10, 13–16, 18–25, 27–32, 34 | 水草遮挡漏判、两缸石头埋深、自相关过高。地形集中查 reef、donha、pond，礁缸必须有大石。12-18、12-16 |
| [desktop-stream](../../tests/desktop-stream.test.js) | — | — | 1, 2, 5, 7, 8 | 保留急滩白沫、实景站点和 40 秒顶流实游。删除静态队形、纹理接缝和重复流场求解。 |
| [desktop-tempo](../../tests/desktop-tempo.test.js) | — | 5, 7, 8 | 1–3, 9 | 巡游后让同一群鱼受惊，保留原速度和横穿要求。重写低速转向检查，区分普通减速和贴壁避让。 |
| [desktop-tools](../../tests/desktop-tools.test.js) | — | 15 | 3, 5 | 保留 Python 发现入口、桌面窗口与文件安全、资产名单和加载边界。删除半精度及化妆砂示例。 |
| [desktop-trajectory-compat](../../tests/desktop-trajectory-compat.test.js) | 1, 2 | — | — | 海葵高度和小丑鱼转向出现末位偏差。12-18 |
| [ecology](../../tests/ecology.test.js) | — | — | 1, 2, 4–18 | 删掉逐缸提示快照，保留混养冲突、无冲突和捕食体长边界。 |
| [edit-session](../../tests/edit-session.test.js) | — | 3, 4, 7, 8 | 1 | 预览中撤销后再修改验证清栈，取消时检查鱼数和位置只恢复一次。保留保存失败。 |
| [feeder](../../tests/feeder.test.js) | — | 2, 3 | 1, 5, 7 | 饲料消费后验证不可重复计数、碎屑生成和回收，另测落沙与强流贴壁。 |
| [fish-parts](../../tests/fish-parts.test.js) | 1, 5–8 | — | 3, 4 | 读取同一像素多次、鳍图集串色、熊猫鼠鳍根断裂和照片残鳍。12-24、`49aba0c`、`eba9466`、`52df125`、`7c53e46`、`e3ecbb4` |
| [fish-pose](../../tests/fish-pose.test.js) | — | — | 1, 2 | 保留骨骼实际重建和子网格共享，去掉缓存身份和帧索引样本。 |
| [fish-runtime](../../tests/fish-runtime.test.js) | 5, 7–9 | — | 2, 4 | 换装、撤销减鱼和只读窗口成长值丢失。`4b42bc0`、`719c907` |
| [fish-sim](../../tests/fish-sim.test.js) | 1 | 2, 3 | — | 吸附加速度从上一轮泄漏。把满员边界放进无渲染场景，去掉私有向量身份。`dea42cb`、12-18 |
| [frame-clock](../../tests/frame-clock.test.js) | — | 1, 4 | 2, 3 | 同一时钟核对步长上限、暂停和隐藏后恢复。停渲帧另由 render-gate 检查。 |
| [gtao](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/gtao.test.js) | — | — | 1–3 | 移除测试内的推导、档位表和独立像素半径算例。后期链仍检测 AO 启停顺序与读写冲突。 |
| [habits](../../tests/habits.test.js) | — | — | 1, 5 | 实际吸附和脱离已走过取点路径。 |
| [identity](../../tests/identity.test.js) | — | — | 1, 2, 4–6 | 保留最大群体的命名去重，删去标签分档、文案和两条鱼的名字差异。 |
| [import-cycles](../../tests/import-cycles.test.js) | 1 | — | — | 模块之间的静态循环。`58758b4` |
| [item-batch](../../tests/item-batch.test.js) | 9 | 10–12 | 1, 2, 4, 5, 7, 8 | 共享几何曾被重复复制。物件移动前后对照批矩阵、复用及重建。12-24 |
| [item-pool](../../tests/item-pool.test.js) | 1, 2, 5 | 3, 6 | 4, 8 | 切回重建、复用后几何改变、重复件撤销。合并跨画质对照，核对每份资源释放和真实淘汰。`e2eab0a` |
| [item-reach](../../tests/item-reach.test.js) | — | — | 2, 5 | 去掉对称钳制算例，保留越界、不对称和超宽物件。 |
| [light-timer](../../tests/light-timer.test.js) | — | — | 1, 2, 4–6 | 保留实际日出、跨午夜和坏参数回退，删掉单独的字符串解析和重复时段。 |
| [lure](../../tests/lure.test.js) | — | 1, 2 | 3–5 | 同一次求力核对吸引和盘旋，另查零距离保护，放弃外圈和强弱梯度抽样。 |
| [media-queue](../../tests/media-queue.test.js) | 7 | — | 4, 5, 9 | 小样失败后错误优先加载锦鲤原件。12-25 |
| [moss-shell](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/moss-shell.test.js) | — | — | 1, 2 | 去掉内部共享、密度比例和档位标记检查。慢件池另查跨画质取回和冷建的逐位一致性。 |
| [pearling](../../tests/pearling.test.js) | — | — | 2 | 保留昼夜、回收、清空行为，去掉空循环不抛错。 |
| [perch-ray](../../tests/perch-ray.test.js) | 3, 9 | — | 1, 5 | NaN 命中导致坐标无效，拖动提交曾测 5,024,824 个三角形，预算小于 60,000。12-25、`0e20383` |
| [photo-gait](../../tests/photo-gait.test.js) | — | — | 2, 3, 5, 7, 8 | 保留巡游、转弯、滑行和相位范围，去掉姿态偏好与频率表。 |
| [plant-hd](../../tests/plant-hd.test.js) | — | 1, 12, 14, 25 | 2–11, 13, 15–24, 27 | 四档几何抽查 kelp 和 carpet 的法线、面数和轮廓。最低档仍逐预设核对总预算。 |
| [post-chain](../../tests/post-chain.test.js) | 1, 2, 11, 12 | 4, 5 | 8 | 编译丢失光照、异常恢复后目标和机位残留。预热与全开首帧共用一次实际绘制。12-24 |
| [quality](../../tests/quality.test.js) | — | 3–5, 17, 20 | 1, 2, 6, 10, 11, 13–16, 18, 19 | 共用低帧率到恢复的一条时间线，核对开场保护、降档、冷却和逐级恢复，另保留预算边界。 |
| [readonly-version](../../tests/readonly-version.test.js) | 1 | — | — | 遇到更高版本的场景存档仍写入饲养数据。`2d814dc` |
| [readonly](../../tests/readonly.test.js) | 1 | — | — | 只读窗口仍落盘。`c55dac6` |
| [reef-arch](../../tests/reef-arch.test.js) | — | 1 | 2–5 | 保留种子 1 的网格、射线、避障和预算，去掉额外三组种子与同参自比。 |
| [reflect](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/reflect.test.js) | — | — | 1, 2 | 移除反射系数排序与档位表，实际倒影绘制顺序和异常恢复由后期链验证。 |
| [render-gate](../../tests/render-gate.test.js) | — | 46, 51, 59 | 1, 2, 4, 5, 9, 10, 12–14, 16–19, 21–28, 30, 32–39, 41–45, 47–49, 52–58, 60 | 逐属性枚举改为按输入类型取代表，保留两种清空缓冲区的重绘、静止和暂停恢复。 |
| [render-sort](../../tests/render-sort.test.js) | — | 1, 2 | 3 | 一次交错绘制核对组、指定顺序、着色器和远近优先级，移除只要求不抛错的检查。 |
| [resource-lifetime](../../tests/resource-lifetime.test.js) | 1–4, 6 | — | — | 零亮度重开、缩略图机位、距离场并发与释放、压缩临时缓冲分配了 6 次而非 3 次。`f9de96c`、12-24 |
| [root-wood](../../tests/root-wood.test.js) | 1, 4 | — | 3, 5 | 23,162 面超出 23,000 面上限，缝两侧法线差 38°。复用第 8 号种子的已有构建。12-25、12-16 |
| [samples](../../tests/samples.test.js) | — | 1 | 4–6, 8–20 | 18 种鱼模选 tetra、clown 完整解码。保留全部小样的文件、原件哈希与首帧预算检查。 |
| [scene-switch](../../tests/scene-switch.test.js) | 2, 3, 6 | 4, 5 | 1 | 活动场景写盘失败和同步编译抛错锁住后续切换。`4f4bd02`、`f9de96c`、12-24 |
| [scenes](../../tests/scenes.test.js) | 9, 30, 35 | 1, 8, 12, 17, 24, 29, 34, 36, 37, 44, 45 | 3, 5, 10, 11, 13–16, 18–23, 25, 27, 28, 39, 47, 48 | 重复 ID、旧预设覆盖、缩略图回滚。清洗抽查 reef 和 river，保存与重置共用写失败场景。12-20、12-15、12-24 |
| [school-trajectory](../../tests/school-trajectory.test.js) | 1, 4 | 2, 3 | — | 吸附行为曾从第 564 步偏离。晚绑定并入逐步回放，另核原生采样、随机扰动和不同种子。12-18 |
| [shader-anchors](../../tests/shader-anchors.test.js) | 3 | — | 1, 2 | 皮革珊瑚透射注入覆盖摆动。`dea42cb` |
| [shadow-fit](../../tests/shadow-fit.test.js) | — | — | 2 | 保留灯光视锥与四角岸线覆盖，去掉半格取整例子。 |
| [shell-lod](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/shell-lod.test.js) | — | — | 1 | 移除密度档位数组的副本，实际外壳材质和场景仍有集成检查。 |
| [shore-lod](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/shore-lod.test.js) | — | — | 1–4 | 去掉质量映射表与下标快照，保留真实切档、面数与复用检查。 |
| [sky](../../tests/sky.test.js) | 6 | — | 1–5 | 切换场景后仍用室内环境光。`f72b4d3` |
| [static-merge](../../tests/static-merge.test.js) | — | 2, 4 | 1, 3 | 带父级变换的合并和混合索引已覆盖平铺正例。 |
| [steering](../../tests/steering.test.js) | — | — | 3–12, 14–17, 19, 21, 22 | 保留转向跨界、边界力、网格等价和 900 步轨迹，减少单独权重与分离曲线的抽样。 |
| [stone-geo](../../tests/stone-geo.test.js) | — | 1, 3 | 2 | 岩峰和板岩各留三个种子测外向与几何边界。去掉美术平面占比和重复构造。 |
| [surface-tex](../../tests/surface-tex.test.js) | 1, 7, 9, 13 | — | 11 | 后台解码位图、旧浏览器回退、回调抛错时重复下载。`f21c18e` |
| [sw-cache](../../tests/sw-cache.test.js) | 1, 2, 5–9, 12–15 | 10, 11, 16 | 3 | 跨安装误删、错误升级和弱网白屏。虚拟时钟直接运行生产版时限。`70f2aa8`、12-24、`8ee0b31` |
| [tank-bounds](../../tests/tank-bounds.test.js) | — | 8 | 1–7, 9 | 保留大池的邻居查询。外扩游域整圈检查在 aquascape，去掉单独的轮廓尺度。 |
| [thread-habit](../../tests/thread-habit.test.js) | — | — | 2, 4 | 保留正向完整穿洞、净空、拒绝和中止，去掉反向镜像和随机数取值检查。 |
| [time-random](../../tests/time-random.test.js) | — | 6 | 1, 3, 4 | 保留固定步长、模拟时钟和局部种子隔离，去掉两点相减、重导出和替身返回值。 |
| [toolchain](../../tests/toolchain.test.js) | 1, 3 | — | 2 | Node 版本和 Vitest 要求不符。`58758b4` |
| [translucency](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/translucency.test.js) | — | — | 1, 2 | 去掉对 Three.js 内置片段的计数，应用材质注入由 shader-anchors 覆盖。 |
| [turbidity](../../tests/turbidity.test.js) | — | 2, 4 | 1, 3, 5 | 保留真实扰动、叠加和恢复，删除初值和重复衰减抽样。 |
| [utils](https://github.com/qibingliang1994-design/aquarium/blob/c561f9a5ab69df0fc4e17ed9629f73d6b39671d4/tests/utils.test.js) | — | — | 1–6 | 去掉初等算例，运动和地形仍经过实际函数，噪声有独立实现的逐点对照。 |
| [weather](../../tests/weather.test.js) | — | 7, 8 | 1, 3–5, 10, 11 | 保留降雨、复原、零强度及坏输入，去掉晴天与画质表快照。 |
| [wood-geo](../../tests/wood-geo.test.js) | — | 6 | 1, 2, 4, 5, 7–10 | 保留 UV、网格面数和高度约束。删除断口标记、纹理样式和枝形抽查。 |
| [write-lock](../../tests/write-lock.test.js) | — | — | 2 | 保留无锁兼容和第二窗口零写入，移除第一窗口持锁的独立成功场景。 |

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
| 第二轮 | 690 | 167.62 s | 16.875 s | 0 |
| 第三轮 | 455 | 140.19 s | 14.055 s | 0 |
| 补回低速转向 | 455 | 139.90 s | 14.005 s | 0 |

两组基准每轮都有两条相同的 ARM64 轨迹失败。清理后每轮全部通过。初始基准有系统后台活动，因此又用基准提交的隔离副本和原始锁文件安装依赖，每轮先看负载与限频，再测 10 次。两组数据分开列出，前后均未开启重试。最终版另装完整 Python 依赖验证，94 项通过，仅 Windows 的 mbcs 检查不适用。完整鱼群模式 14 项通过。只用 Git 跟踪文件的副本有 443 项通过、11 项按原条件跳过。缺扫描资产时两个带模型样例由一条跳过提示代替，因此总数是 454。

在隔离副本中每次只引入一个错误，累计 31 次都在指定断言处失败，对应干净版本通过。原有 11 个反例包括旧版重复 ID 分配、跨缸共用加速度、每帧清零习性力、两项弱网时限扩大十倍、漏报绘图缓冲区重设、失去盘旋力、穿模漏计、水草不降档、满员仍入缸和漏报读写冲突。每帧清零习性力能复现第 564 步的首次偏离。

针对合并后的操作，另测了 12 个错误。存档类包括混入外部键、饱食度零值丢失、第五条鱼不成长、里程碑差一颗、重做栈未清和写失败丢缩略图。切景和绘制类包括加载失败仍换模、未移动就重建批次、开场提前降档、隐藏时间计入帧率、同材质排序颠倒和并发切换返回错误状态。

历史 Actions 一共 26 次，19 次成功、4 次被后续推送取消、3 次失败。成功的端到端中位数为 121 秒（含发布）。排除取消后，环境或超时问题共 3/22（13.6%）。当时没有 PR 检查，无法据此估计 PR 的随机失败率。

- [太湖石超时](https://github.com/qibingliang1994-design/aquarium/actions/runs/50031132272/job/154228865083)占 1/22，约 4.5%。没有同一提交重跑转绿的记录，不能确认是随机失败。
- 两次缺少 numpy 占 2/22，约 9.1%，见[第一次](https://github.com/qibingliang1994-design/aquarium/actions/runs/50945657378/job/157272329568)和[第二次](https://github.com/qibingliang1994-design/aquarium/actions/runs/51076961248/job/157711798547)。这是可复现的环境故障。历史上的这两类问题已有修复，本次保留原有时限，补查部分安装依赖的情况。

### 低速转向

基准的青麒麟用例在种子 40 下跑 60 秒，只有 22 个低速样本，未执行要求超过 30 个样本的断言。延长至 120 秒后，130 个样本混算的转速 P95 为 1.342 rad/s。逐帧复核发现，超限帧集中在同一次贴壁转弯。

运行 `npm test -- tests/desktop-tempo.test.js -t 几乎停住` 可复查两个各 60 秒的场景。低速仍指未趴底、速度小于每秒 0.1 个体长。转角按相邻帧的实际朝向计算，跨过 ±π 时取短弧。

- 种子 2 在开阔水域采到 227 个低速样本，转速 P95 为 1.030 rad/s。普通低速样本必须超过 30 个，P95 仍须低于 1.2 rad/s。
- 种子 40 有 22 个低速避墙样本。只有鱼已越过日常活动区边界且正在主动避墙，才适用巡游转速上限（青麒麟为 1.584 rad/s）。实测峰值 1.378 rad/s，约 2.33 秒后游回活动区。未采到避墙或未游回都会失败。
- 每段连续低速累计转角最多半圈，避免漏掉缓慢打转。避墙时提速后继续累计到游回活动区为止。鱼的运动代码和参数未改。

新增的 8 个反例覆盖开阔水域误报避墙并超速、缓慢打转、避墙超速、避墙后兜圈、未游回、缺少避墙场景、普通低速仅 30 帧，以及合并场景后忽略受惊信号。
