# 造景第二轮优化 v3 · 四景实施与验收报告

2026-12-16 · 改前基准 `510d77c` · 验收时使用本地工作区。接续 [v2 报告](../aquascape-review-v2/README.md)中部分通过的四景，v2 资料未改动。

## 结论

经典混养、山间溪流、江南园林、荷兰草缸的指定未达项均已解决，四景通过验收。其余九景的主视图未见明显回归。`npm.cmd run check` 通过，两轮测试未见明显性能退化。

[改前改后总览（每对左改前、右改后）](总览-改前改后.jpg)

**查看新布局**　没有做旧存档迁移。建议在干净的浏览器环境查看新版预设，避免覆盖个人布景。经典混养、江南园林和荷兰草缸改了预设。山间溪流的绕流水纹由运行时按实际石位计算，无需重置布局。

## 逐景验收

改前改后使用相同机位、FOV、日光和 L0 锁档。图在 [before/](before/) 与 [after/](after/)。

### 经典混养 · 通过

[概念图](../aquascape-review-2026-12-15/classic-concept.jpg) · [改前](before/classic-default-before.jpg) · [改后](after/classic-default-after.jpg) · [根部](after/classic-root-after.jpg) · [大枝](after/classic-branch-after.jpg)

- 新增物件「伸枝沉木」`crownWood`，只给经典混养使用。大枝向右上伸远，脚前三条长根跨过板岩扎进砂里。
- 避障点沿大枝分布，鱼群会绕开枝冠。没有改鱼群行为代码。

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| 大枝右伸到 x | 0.32 | 0.92 |
| 主木最高点（水面 1.84） | 1.58 | 1.67 |
| 主木投影像素（隐藏鱼群） | 19200 | 25410 |
| 鱼群遮挡率，20 帧均值 · 最大 | 8.2% · 25.4% | 4.5% · 11.8% |

- 主木遮挡率由[单独的采样脚本](tools/wood_visible.py)测得。使用接近默认机位的固定视角、L2 画质，关闭合批，每 3 秒比较一次显示和隐藏鱼群的画面，连续 60 秒共取 20 帧。[统计记录](verify/classic-wood.txt)
- 砂路、缸盖、气石、8 种 64 条鱼保留。主木所有顶点都在玻璃内壁以内。
- 余下差异：概念图的枝梢伸出水面，这里按要求留在水下。单条大鱼仍会短时挡住局部枝条。

### 山间溪流 · 通过

[概念图](../aquascape-review-2026-12-15/scenes/stream-target.jpg) · [俯视前](before/stream-default-before.jpg) · [后](after/stream-default-after.jpg) · [低视角前](before/stream-low2-before.jpg) · [后](after/stream-low2-after.jpg) · [露石近景](after/stream-rocks-after.jpg)

- 水纹位置由石头网格与水面的真实交线算出，挤在一起的石头按一堆处理。迎流面是几道短驻波，两侧水纹向下游张开，石后是顺流细纹，没有成整圈的同心波。
- 编辑时石头露出水面，水纹出现在它的实际位置，移动后跟随，放弃编辑后消失。[记录](verify/checks.txt)
- 只在溪流启用。小河、睡莲池塘、大户外池塘和玻璃缸的绕流数都是 0。
- 余下差异：默认俯视下水纹较淡，低视角和近景更清楚。概念图的激流白沫没有做。低画质会隐藏部分岸石，对应水纹同步减少，石堆数 L0 为 7，L2 为 5，L4 和 L6 为 2。

### 江南园林 · 通过

[概念图](../aquascape-review-2026-12-15/scenes/garden-target.jpg) · [改前](before/garden-default-before.jpg) · [改后](after/garden-default-after.jpg) · [太湖石近景前](before/garden-taihu-before.jpg) · [后](after/garden-taihu-after.jpg)

- 三块太湖石都有前后贯穿的孔，正面能透出背景。测试用正面光线逐块确认透光面积。
- 贴图换成仓库已有的浅色层岩，石色从橙褐变为灰白偏暖。
- 桥头和桥洞没改。钻洞 120 秒，金鱼、锦鲤、鼠鱼都没有碰到桥拱，最小净空 0.034。[记录](verify/thread-clearance.txt)
- 余下差异：贯穿孔朝正面，从斜侧看主要是凹窝，看不到透光。

### 荷兰草缸 · 通过

[概念图](../aquascape-review-2026-12-15/scenes/planted-target.jpg) · [斜侧前](before/planted-side-before.jpg) · [后](after/planted-side-after.jpg) · [右前角前](before/planted-corner-before.jpg) · [后](after/planted-corner-after.jpg) · [俯视角落](after/planted-cornerTop-after.jpg)

- 草毯转向贴着右玻璃铺，从中层一路接到前角，砂路没有遮挡。
- 右侧 270 株草的根都埋入砂面 0.011 至 0.022，没有悬空。草根最远 x=2.17、z=0.77，在玻璃内壁 2.265、0.865 以内，叶尖沿用原有玻璃裁剪。
- 余下差异：前沿贴玻璃处仍有约 0.1 宽的底土，与左岸一致，概念图也有可见的底床断面。

## 其他九景

- 对[九组主视图](others/)用 Pillow 转为 8 位灰度图，逐像素绝对差的中位数为 0 至 1。两图平均灰度之差的绝对值最大约 0.114（睡莲池塘，满量程 255）。对照图中未见布局或材质的明显变化。
- 默认老根沉木的同种子外形不变，有测试守着，灰色山脉不受影响。

## 动态与运行

每段连续 30 帧，步长 1/60。数值为二阶差分 p99，越大闪烁越强。[图](motion/) · [数据](motion/flicker.txt)

| 视角 | 溪流俯视 | 溪流低视角 | 溪流露石 | 经典 | 荷兰草缸 | 江南园林 |
| --- | --- | --- | --- | --- | --- | --- |
| 改前 → 改后 | 13 → 13 | 6 → 5 | 6 → 6 | 26 → 26 | 19 → 19 | 31 → 24 |

- 13 景都跑了切景往返、移动与撤销、渲染审计和 60 秒模拟。审计无违规，控制台无错误，没有鱼沉砂或出界。[数据](verify/verify.json)
- 经典混养批测中板岩的撤销误差为 0.00049。脚本先尝试拖动，再回退到微调，只撤销了一步。分别[单步复查](verify/checks.txt)板岩和主木，撤销误差均为 0。
- 夜间、L2、L6 的主视与斜侧已逐张看图，溪流另看了 L6 低视角。[night/](night/) · [q2/](q2/) · [q6/](q6/)

## 性能

RTX 5070 Ti，无头 Edge，1200 × 675，锁 L0。截图全部结束后单独测两轮。数值为逐帧强制完成的耗时，中位·P95，单位 ms。

| 景 | 改前（两轮） | 改后（两轮） |
| --- | --- | --- |
| classic | 3.1·3.5 / 3.1·3.4 | 3.1·3.5 / 3.0·3.4 |
| stream | 3.0·3.4 / 3.0·3.5 | 3.1·3.5 / 3.1·3.4 |
| garden | 2.7·3.0 / 2.7·3.1 | 2.7·3.1 / 2.7·3.0 |
| planted | 3.2·3.6 / 3.3·3.7 | 3.3·3.7 / 3.3·3.8 |

真实帧间隔改前改后中位都约 18 ms，P95 不超过 18.2 ms，受显示刷新上限约束。[第一轮](verify/perf-1.json) · [第二轮](verify/perf-2.json)

## 工程检查与改动

`npm.cmd run check` 退出码 0：lint、类型检查、构建通过，65 个测试文件 431 条全部通过。鱼群轨迹基准没有重录。

- 新增 [rock-ripples.js](../../src/scene/rock-ripples.js) 和 [aquascape-v3.test.js](../../tests/aquascape-v3.test.js)。测试发现并修复了网格顶点恰好落在水面时漏判交线的问题。
- 共用代码：`tank.js` 的水面着色器加了绕流段，数量为 0 时跳过。`root-wood-geo.js` 加了可选变体。`scene-runtime.js` 在流水水域重算露石。
- `taihu.js` 的形状和贴图对所有太湖石生效，当前只有江南园林使用。玩家自己摆的太湖石外形也会变。
- 存档格式版本从 5 升到 6，因为新增了物件类型。

## 局限

- 只在一台高端显卡和无头 Edge 上测过，没有测核显、手机和触屏。
- 连续帧每段 0.5 秒，水纹长时间漂移只做了静帧抽查，没有长时间人工观看。

## 复现

脚本与机位在 [tools/](tools/)，实拍坐标在 [before/log.json](before/log.json) 和 [after/log.json](after/log.json)。把 `510d77c` 导出到仓库外并接上 `node_modules`，用 5191 端口启动 Vite，本仓库用 5190。完整批次输出在 [run-log.txt](verify/run-log.txt)。

```powershell
python docs/aquascape-review-v3/tools/shoot.py work <输出目录> after classic,stream,garden,planted default,side
python docs/aquascape-review-v3/tools/seq.py work <输出目录>
python -X utf8 docs/aquascape-review-v3/tools/checks.py
python docs/aquascape-review-v3/tools/wood_visible.py work <输出.txt>
python docs/aquascape-review-v3/tools/perf.py <输出.json>
```
