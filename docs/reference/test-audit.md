# 测试清理记录 · 2026-12-26

基准为 `c561f9a`。审查窗口从 2026-11-26 10:37:26 到 2026-12-26 10:37:26 UTC。这个清单记录当次判断，不要求以后新增用例更新统计。

## 哪些测试拦过问题

10 个已合并 PR（#1–#8、#10、#11）当时都没有 PR 检查。原工作流只在推送到 main 或手动启动时运行。核对了 Actions 日志、PR 变更、两台开发机可访问的本项目代理记录，并用修复前实现回放。只把能对应到错误结果、破坏性变更或超出已有预算的断言标成 **good tests**。缺库、仅因新接口不存在而报错、单纯超时均不计入。

例如，#5 的珊瑚附着优化前一次提交要测 5,024,824 个三角形，测试要求小于 60,000。#4 的旧版弱网回访和 #10 的切景重建也能复现。表中短哈希指对应的修复或行为变更，月日指本地失败记录。代理对话和私有路径不入库。

- 基准有 983 条 Vitest 结果，包含一个 Python 发现入口。单列 122 个 Python 方法做审查，总计 1,105 项。实际执行次数和耗时不重复加 Python。
- 先标出 119 项 good tests。其余 986 项按 9 个互斥组交给 3 个小模型分批审核，初筛为 keep 959、trim 18、delete 9。逐项复核疑点、检查重复覆盖和空断言后，最终为 **keep 905、trim 71、delete 10**。保留着色器诊断的负对照，以及仍注册在 `waivers.RULES` 的边界校验。
- **下表未列的文件和序号全部为 keep**。trim 保留行为，合并重复搭建或断言。delete 删除空项、重复项、退役约束或替身自检。good tests 优先归类，合并执行时保留原有反例。Vitest 删除 10 项，另将 6 项合并到已有场景，新增 1 条绘图缓冲区重绘路径，净减少 15 项。
- 序号从 1 起，固定指向基准。JS 按同文件 Vitest JSON 的 `assertionResults` 顺序，使用装有本地扫描资产的默认模式。Python 按文件内方法的源码顺序。用 `git show c561f9a:tests/catalog.test.js` 等查看原始用例。链接打开当前文件。原 desktop-fish 的第 7–8 条移至 [扫描场景](../../tests/desktop-fish-scan.test.js)，第 9–16 条移至 [编辑场景](../../tests/desktop-fish-edit.test.js)。

| 基准文件 | good tests | trim | delete | 反例或取舍依据 |
| --- | --- | --- | --- | --- |
| [test_fishslice.py](../../desktop/tools/test_fishslice.py) | 15 | — | — | 鱼鳍边缘的时间历史不能抖动。`363b487` |
| [test_flicker.py](../../desktop/tools/test_flicker.py) | — | 10 | — | 6 块用独立均值核对边缘面积。 |
| [test_tools.py](../../desktop/tools/test_tools.py) | 7, 9, 35, 44, 47, 49, 60 | 11, 43 | — | 单样本签收、躯干图恢复、错配豁免、鳍条覆盖、反光阈值、色度权重、跨目录锁。精简最近点对照，原片缺失也测缓存。12-19、12-18、`14643e2` |
| [aquascape-v3](../../tests/aquascape-v3.test.js) | — | 5 | — | 5,808 条光线改取首个实心面，逐点比对一致。 |
| [aquascape](../../tests/aquascape.test.js) | — | 2, 6–9 | — | 落点并入 scenes，所有种子保留，顶点直接逐位比较。 |
| [arrival](../../tests/arrival.test.js) | 2, 3, 5 | — | — | 两次写盘之间中断或只读重开，仍最多领一次鱼。`27bcac3`、`21726b6` |
| [backup-import](../../tests/backup-import.test.js) | 1, 3 | — | — | 写入途中的常规存档会覆盖导入值。`c55dac6` |
| [catalog](../../tests/catalog.test.js) | — | 2, 9, 10, 12 | 3, 6, 11, 13 | 移除旧导出身份、三件退役资产名单和假换装状态机，仍读取在用模型并核来源。 |
| [daynight](../../tests/daynight.test.js) | 1 | — | — | 夜晚背景和远山仍在发光。`c2b4d9f` |
| [desktop-coarse](../../tests/desktop-coarse.test.js) | 2 | — | — | 简化网格留下 28 条未配对边。`bcc3230` |
| [desktop-fin-fold](../../tests/desktop-fin-fold.test.js) | 1–4, 8, 9 | — | — | 马夫鱼鳍根反向、熊猫鼠鼻孔越线、真实模型换气和贴壁、嘴槽反向边。12-19、12-18 |
| [desktop-fish-escape](../../tests/desktop-fish-escape.test.js) | 1, 2 | — | — | 窄缝和顶墙时的恢复。12-19 |
| [desktop-fish-real](../../tests/desktop-fish-real.test.js) | 2, 3, 8–10, 22, 23, 46, 47, 49 | 24–36 | — | 头尾振幅与相位、换气翻身、图集尺寸和触丝避障。资产清单改对照鱼种模型名。12-21、12-18、12-19 |
| [desktop-fish](../../tests/desktop-fish.test.js) | 3, 7, 8 | 5, 6 | — | 距离高估和两组扫描穿模。独立裁判共用静态索引，编辑、扫描分文件运行。12-16 |
| [desktop-images](../../tests/desktop-images.test.js) | 1 | — | — | 实例代理多填矩阵。12-24 |
| [desktop-light-rig](../../tests/desktop-light-rig.test.js) | 1 | — | — | 日光曝光和室内光不一致。`6e4faea` |
| [desktop-light](../../tests/desktop-light.test.js) | 7, 8, 10, 19 | 16 | 12, 26 | 光周期和曝光回归。删去同参重算和已撤销的 tweaks，保留当前值往返。`6e4faea` |
| [desktop-lotus](../../tests/desktop-lotus.test.js) | — | 8, 11, 12 | — | 删去函数名子串、同参自比和重复鱼单，验证随体长缩放的速度与间距。 |
| [desktop-pellet-contact](../../tests/desktop-pellet-contact.test.js) | 5, 8, 9 | — | — | 头尾分离不足、饵料离嘴仍消失、吞咽偏移。12-21、`c868bdc`、12-20 |
| [desktop-pin](../../tests/desktop-pin.test.js) | 1, 2 | — | — | 移动定姿时鱼尾漂移。`c561f9a`、12-26 |
| [desktop-plant-edit](../../tests/desktop-plant-edit.test.js) | 2, 3 | — | — | 拖放后受压植株未移除，重载和现场不同。12-18 |
| [desktop-plant-velocity](../../tests/desktop-plant-velocity.test.js) | 1–3 | — | — | 阔叶、针草和软珊瑚的前后帧变换。12-18 |
| [desktop-render](../../tests/desktop-render.test.js) | 1, 2, 4 | — | — | 撒食回放、两帧焦散配对和慢移采样刷新。12-18、12-19 |
| [desktop-river](../../tests/desktop-river.test.js) | — | 7 | — | 删掉指定尺寸对应 RGBA 缓冲长度的断言，保留石表。 |
| [desktop-scene](../../tests/desktop-scene.test.js) | 2, 17, 26, 35 | — | 9 | 水草遮挡漏判、两缸石头埋深、自相关过高。半径超过 0.25 的石头才有堆沙用例，水草缸没有。12-18、12-16 |
| [desktop-stream](../../tests/desktop-stream.test.js) | — | 7 | — | 去掉函数类型检查，仍检验泡沫范围和接缝。 |
| [desktop-tempo](../../tests/desktop-tempo.test.js) | — | 1 | 7 | 删除同参自比和 60 秒内没有执行过断言的低速场景，见下文。 |
| [desktop-trajectory-compat](../../tests/desktop-trajectory-compat.test.js) | 1, 2 | — | — | 海葵高度和小丑鱼转向出现末位偏差。12-18 |
| [ecology](../../tests/ecology.test.js) | — | — | 16 | 已逐个验证 13 个预设，完整名单由 aquascape 核对。 |
| [fish-parts](../../tests/fish-parts.test.js) | 1, 5–8 | — | — | 读取同一像素多次、鳍图集串色、熊猫鼠鳍根断裂和照片残鳍。12-24、`49aba0c`、`eba9466`、`52df125`、`7c53e46`、`e3ecbb4` |
| [fish-runtime](../../tests/fish-runtime.test.js) | 5, 7–9 | — | — | 换装、撤销减鱼和只读窗口成长值丢失。`4b42bc0`、`719c907` |
| [fish-sim](../../tests/fish-sim.test.js) | 1 | — | — | 吸附加速度从上一轮泄漏。`dea42cb`、12-18 |
| [import-cycles](../../tests/import-cycles.test.js) | 1 | — | — | 模块之间的静态循环。`58758b4` |
| [item-batch](../../tests/item-batch.test.js) | 9 | — | — | 重复复制共享几何。12-24 |
| [item-pool](../../tests/item-pool.test.js) | 1, 2, 5 | 3, 6, 8 | — | 切回重建、复用后几何改变、重复件撤销。合并跨画质对照，核对每份资源释放和真实淘汰。`e2eab0a` |
| [media-queue](../../tests/media-queue.test.js) | 7 | — | — | 小样失败后错误优先加载锦鲤原件。12-25 |
| [perch-ray](../../tests/perch-ray.test.js) | 3, 9 | — | — | NaN 命中导致坐标无效，拖动提交曾测 5,024,824 个三角形，预算小于 60,000。12-25、`0e20383` |
| [post-chain](../../tests/post-chain.test.js) | 1, 2, 11, 12 | 4 | — | 编译丢失光照、异常恢复时目标和机位残留。材质改为跨帧对照。12-24 |
| [readonly-version](../../tests/readonly-version.test.js) | 1 | — | — | 遇到更高版本的场景存档仍写入饲养数据。`2d814dc` |
| [readonly](../../tests/readonly.test.js) | 1 | — | — | 只读窗口仍落盘。`c55dac6` |
| [reef-arch](../../tests/reef-arch.test.js) | — | 1–5 | — | 保留四组有名种子，顶点逐位核对。 |
| [render-gate](../../tests/render-gate.test.js) | — | 46, 51 | — | 把尺寸替身的计数并入两条真实的重绘路径。 |
| [resource-lifetime](../../tests/resource-lifetime.test.js) | 1–4, 6 | — | — | 零亮度重开、缩略图机位、距离场并发与释放、压缩临时缓冲分配了 6 次而非 3 次。`f9de96c`、12-24 |
| [root-wood](../../tests/root-wood.test.js) | 1, 4 | — | — | 23,162 面超出 23,000 面上限，缝两侧法线差 38°。复用第 8 号种子的已有构建。12-25、12-16 |
| [scene-switch](../../tests/scene-switch.test.js) | 2, 3, 6 | — | — | 活动场景写盘失败和同步编译抛错锁住后续切换。`4f4bd02`、`f9de96c`、12-24 |
| [scenes](../../tests/scenes.test.js) | 9, 30, 35 | 1, 8, 11–23, 27 | 3 | 重复 ID、旧预设覆盖、缩略图回滚。目录顺序由 catalog 守，局部种子移至 time-random。12-20、12-15、12-24 |
| [school-trajectory](../../tests/school-trajectory.test.js) | 1, 4 | 2, 3 | — | 吸附行为曾从第 564 步偏离。晚绑定并入逐步回放，另核原生采样、随机扰动和不同种子。12-18 |
| [shader-anchors](../../tests/shader-anchors.test.js) | 3 | — | — | 皮革珊瑚透射注入覆盖摆动。`dea42cb` |
| [sky](../../tests/sky.test.js) | 6 | — | — | 切换场景后仍用室内环境光。`f72b4d3` |
| [surface-tex](../../tests/surface-tex.test.js) | 1, 7, 9, 13 | — | — | 后台解码位图、旧浏览器回退、回调抛错时重复下载。`f21c18e` |
| [sw-cache](../../tests/sw-cache.test.js) | 1, 2, 5–9, 12–15 | 10, 11, 16 | — | 跨安装误删、错误升级和弱网白屏。虚拟时钟直接运行生产版时限。`70f2aa8`、12-24、`8ee0b31` |
| [time-random](../../tests/time-random.test.js) | — | 4, 6 | — | 固定端点覆盖单双参数，局部源隔离按输出检验。 |
| [toolchain](../../tests/toolchain.test.js) | 1, 3 | — | — | Node 版本和 Vitest 要求不符。`58758b4` |
| [utils](../../tests/utils.test.js) | — | 5, 6 | — | 噪声值不与自身比较，随机抽样移到 time-random 的受控端点。 |

## 复查和边界

在同一台 Apple Silicon Mac 上用 Node 24.12.0、npm 11.6.2、Vitest 5.0.5、系统 Python 3.9.6 和同一份桌面资产，逐轮串行执行以下命令。每次输出到不同文件，外层 `time` 统计 npm 启动到退出。基准保留非零退出码，按文件和完整标题核对每轮的结果。

```sh
/usr/bin/time -p npm test -- --reporter=default --reporter=json --outputFile.json=/tmp/aquarium-run.json
```

| 本机 | 用例 | 10 轮总计 | 单轮中位数 | 结果有变化的用例 |
| --- | --- | ---: | ---: | ---: |
| 原版 | 983 | 264.39 s | 26.385 s | 0 |
| 原版空闲复核 | 983 | 268.86 s | 26.955 s | 0 |
| 清理后 | 968 | 203.14 s | 20.380 s | 0 |

两组基准每轮都有两条相同的 ARM64 轨迹失败。清理后每轮全部通过。初始基准有系统后台活动，因此又用基准提交的隔离副本和原始锁文件安装依赖，每轮先看负载与限频，再测 10 次。两组数据分开列出，前后均未开启重试。Python 另在最小依赖、图像库、加 playwright、完整依赖四种环境验证，完整环境通过 121 项，仅 Windows 的 mbcs 检查不适用。

历史 Actions 一共 26 次，19 次成功、4 次被后续推送取消、3 次失败。成功的端到端中位数为 121 秒（含发布）。按有成功或失败结论的 22 次计算：

- [太湖石超时](https://github.com/qibingliang1994-design/aquarium/actions/runs/50031132272/job/154228865083)占 1/22，约 4.5%。没有同一提交重跑转绿的记录，不能确认是随机失败。
- 两次缺少 numpy 占 2/22，约 9.1%，见[第一次](https://github.com/qibingliang1994-design/aquarium/actions/runs/50945657378/job/157272329568)和[第二次](https://github.com/qibingliang1994-design/aquarium/actions/runs/51076961248/job/157711798547)。这是可复现的环境故障。历史上的这两类问题已有修复，本次保留原有时限，补查部分安装依赖的情况。

低速转向另有待查现象。对基准的 `desktop-tempo` 运行 `npm test -- tests/desktop-tempo.test.js -t 几乎停住 --expect.requireAssertions` 可复现空用例。种子 40、两条青麒麟、60 秒只得到 22 个样本，原逻辑要求超过 30 个才断言。仅将这条用例的时长改为 120 秒，并将条件改为显式样本量断言，130 个样本的 95 分位转速为 1.342 rad/s，高于原值 1.2。扩展实验单独记录，未改鱼的参数或调整上限。
