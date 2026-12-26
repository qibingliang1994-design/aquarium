# 桌面标杆（WebGPU + TSL）

高规格桌面端，九个室内缸都在这里：经典混养、荷兰草缸、珊瑚礁、岩组、苔石山、悠然、灰色山脉、锦鲤石庭、江南园林。另有四口自然水域：睡莲池塘（`?scene=lotus`，水面约 5.2×3.6 米）、林间小河（`?scene=river`，约 7.8 米长、两米来宽，有水流）、山间溪流（`?scene=stream`，约 6.8 米长，有急滩和白水）和大户外池塘（`?scene=outdoor`，水面约 6.1×3.9 米，石砌岸，有松、枫和石灯）。规格见 [desktop-tank-realism-spec.md](../docs/desktop-tank-realism-spec.md)，验收见 [Phase 0 报告](../docs/desktop-poc-phase0/README.md) 与 [Phase 3 报告](../docs/desktop-phase3/README.md)（九缸已落地，进度与缺口见规格 5.1 节）。鱼类重构是 Phase 4 专项，规格见 [desktop-fish-realism-spec.md](../docs/desktop-fish-realism-spec.md)，做鱼的流程与选项见 [scripts/fish/HANDBOOK.md](scripts/fish/HANDBOOK.md)。后续各阶段见[长期计划](../docs/desktop-roadmap.md)。新一轮鱼类真实性升级规格与 Phase 0 架构门禁见 [desktop-fish-realism-v2-spec.md](../docs/desktop-fish-realism-v2-spec.md)。专业缸灯（通道调光、光周期、测光）见 [desktop-lighting-spec.md](../docs/desktop-lighting-spec.md)，九缸已实施，[总验](../docs/desktop-lighting/README.md)通过，待最终签收。three 与 vite 用仓库根目录的依赖，鱼群模拟和底层工具直接引用 `../src/`。

## 运行

```bash
cd desktop
npm install          # Electron 与减面工具
npm run assets       # 下载扫描原件→ 加工 → 减面 → 石、木、草、珊瑚 → 审计；需要 Python + Pillow + numpy，木、草、珊瑚和新版鱼还要 Blender 5.3（环境变量 BLENDER 指定路径）
npm run dev          # http://127.0.0.1:5195/?scene=reef ，需要支持 WebGPU 的 Chrome / Edge；不带参数是经典混养
npm run install:local     # 构建并装到本机，桌面放图标；更新就是再跑一次。改安装位置设 AQ_INSTALL，默认 D:\Program Files\Aquarium
python -X utf8 tools/portable/build.py     # 把装好的那一版做成单个 exe 放到桌面，第一次打开解到 %LOCALAPPDATA%\AquariumPortable；加 --small 压到 1 GB 以内，加 --no-motion 不带两种金鱼的实拍动作
npm run build && npm run shell     # 不安装，直接开桌面壳，F11 全屏
```

装好的程序双击桌面图标就开，记得上次的缸、窗口和是否全屏。造景、灯光和窗口状态都在 `%APPDATA%\aquarium-desktop`，更新不影响它们，`npm run shell` 也共用这一份。最小化时停止渲染，再点图标只会把已开的窗口叫到前面。卸载时删掉安装目录和桌面图标。安装目录里带着两种金鱼的实拍动作，原许可限非商业研究，**不要外传**。

装完用 `python -X utf8 tools/app.py check` 走一遍全屏、关掉再开、把每口缸都打开一次（约 2 分钟，用临时存档）。`tools/app.py soak --hours 4` 长开并每分钟记内存、显存、温度和帧时，`--switch 1` 改成每分钟换一口缸，`--busy` 开着声音（静音播放）每分钟撒食、敲玻璃、逗鱼、认鱼。

资产来自 [Poly Haven](https://polyhaven.com) 与史密森学会开放获取（珊瑚），全部 CC0，清单是 `assets.manifest.json` 和各构建目录里的 `sources.json` / `manifest.json`。原件和产物都不入 Git。

## 看缸时能做什么

主栏首项显示当前水景，点开后按水族箱和自然水域分组选缸。短窗口里部分文字收为图标，悬停可看功能。用键盘打开灯光面板会把焦点移到面板里，Esc 关闭并还焦。启动缺资产、设备不可用或首帧失败会给出原因和重新加载按钮。

- 点一条鱼：出识鱼卡，写着名字、这一条多长、水层、食性和一句习性。
- 点水里：撒一撮鱼食。主栏的“喂食”也一样。
- 快速点两下：敲玻璃，鱼会惊散，几秒后平静。
- 主栏“逗鱼”：光标变成一粒光，鱼会追着玩。再点一次或按 Esc 收起。
- 主栏“声音”：水声、吃食声，默认关，记得上次开没开。
- 主栏“拍照”：存一张 4K 图，不带界面。装好的程序存到“图片\水族箱”，浏览器里存到下载目录。

睡莲池塘、林间小河、山间溪流和大户外池塘是自然水域，俯身往下看，没有玻璃和灯架，有几处不同：快速点两下是拍水；“灯光”换成“天色”，有白天、傍晚、月夜和跟随时间；声音是风声加偶尔一滴水，小河和溪流另有流水声，鱼食也会顺水漂走；点在岸上没有反应；暂时不能编辑造景。

## 结构

| 文件 | 职责 |
| --- | --- |
| `optics.js` `images.js` | 平板折射：把水下顶点搬到视位置，每个入射面 × 镜像面一张像，一个 pass 画完；水草、青苔按箱、鱼按条剔除 |
| `gbuffer.js` | 只写几何与材质属性的材质；法线贴图、双面叶片、速度向量 |
| `passes.wgsl.js` `pipeline.js` | 光照（PCSS、透射、焦散）→ SSGI / 体积光 → 合成 → 水与玻璃界面 → TAA → AgX → 操作界面的玻璃 |
| `gi.js` `voxelize.js` | 体素场 + 辐照度探针，多次反弹，缸内与室内各一组 |
| `waves.js` `lamps.js` | 水面波谱与焦散图；缸灯与深度图（静物缓存，动物每帧叠加） |
| `bc.js` | 加载期在 GPU 上把贴图压成 BC7 / BC5。直接写入各级 mip，同批同尺寸贴图复用临时缓冲 |
| `nature/` `shells/bank.js` | 自然水域：太阳与程序天空（`sun.js` `sky.js` `shade.wgsl.js`）、池底连着岸的高度场（`ground.js`）、睡莲（`lily.js`）、岸边草木和滩石（`flora.js` `scatter.js`，小石子由 `coarse.js` 减面）、庭院的树、石灯和压岸石（`garden.js`）。有水流的场景写 `land.flow`，另有流速图（`current.js`）、河面波纹（`riffle.js`）、白水（`foam.js`，`flow.foam` 写了才有）、顺流的水草（`weed.js`）和漂着的落叶（`drift.js`）。`dims.js` 的 `WATERS` 登记水体尺寸，`OPEN` 为真时光学、灯光和界面走水面俯看的分支；九缸编出的着色器和没有这条分支时逐字相同 |
| `warm.js` | 首帧前并行编译渲染管线，预热时跳过绘制与计算。升级 three 时复核 r187 WebGPU 后端的 `createRenderPipeline` 任务数组、管线错误标记和 `draw` 钩子 |
| `dof.js` | 景深：f/8 口径，容差内完全锐利，只柔化极近 / 极远 |
| `scenes/` `library.js` | 九个水族箱和四处自然水域的布局数据（纯数据，字段说明在 `schema.js`）；资产、水草物种与软体的登记 |
| `shells/` `room.js` | 六种缸型（缸框、柜、灯、水里的固定件）、缸背、室内 |
| `aquascape.js` `build/` | 按布局建底床、石木、珊瑚、水草、苔藓，并给出避障实体、洞和海葵位置 |
| `fish.js` `fish/` | 鱼群视图、零穿模碰撞、花纹；小丑鱼守海葵，粗网格为它保留触手间隙，精细碰撞保留每根触手和口盘，给随流摆动的软珊瑚留出与模型缩放一致的摆幅。巡游的快慢和去处在 `tempo.js`，转弯、到边拐弯和相遇让位在 `helm.js`，追食在 `pursuit.js`，各鱼种的动作参数在 `world.js` 的 `MOVE`（`stroke` 是尾尖摆幅，`pulse` 是摆几下滑一段的节奏），按真鱼实测拟合的体轴波形在 `species.js` 的 `wave`；其中 `hinge` 定转弯时哪一段弯，头骨不弯，弯曲从身体中段传到尾巴，尾段晚弯多少存在摆尾相位的整数部分（`body.js` 的 `pack`） |
| `light/` | 缸灯：`rig.js` 灯状态的唯一写入口（改灯只走 `light.set`，不直接写 uniform）、`spectrum.js` 光谱、`presets.js` 预设与存档清洗、`schedule.js` 光周期、`director.js` 控制器、`panel.js` 面板、`dock.js` 面板打开时给它让位、`probe.js` `photometry.js` `meter.js` 测光 |
| `glass/` `icons.js` | 液态玻璃界面：`pass.js` 折射通道（成片之后，只画界面那一块）、`stage.js` 把 DOM 位置变成玻璃形状、`motion.js` 弹簧与形变（纯函数）；主栏图标 |
| `ui.js` `editor.js` `pick.js` `store.js` `feed.js` | 界面、编辑、折射拾取、存档（`aquarium.desktop.v1`）、喂食。青麒麟不吃人工饲料 |
| `play.js` `sound.js` `lure.js` `photo.js` | 陪伴：点击分派与敲玻璃、合成的环境声、逗鱼光点、4K 拍照。识鱼卡在 `fish/card.js`，资料在 `fish/facts.js` |
| `debug.js` | `window.__dt`：机位、定格、通道剥离、计时、退回开场状态（`fish/rewind.js`）、热换鱼素材（`fish/swap.js`） |

## 日光预设

日光和作息白天的室内光均为 42%，水草 36%、珊瑚 32%、黄昏 18%、深海蓝 6%、夜灯 3.5%。日光保留白通道满功率，礁缸另用冷白滤色 `[0.80, 0.92, 1]`，不额外激发荧光。

日光、水草、珊瑚和作息白天按场景基础曝光的 80% 输出（中式两缸 1.84，其余 2.0），镜头杂散光取画面均值的 0.5%，AgX 前减缓暗部反差。跟随主灯的背光板按原光量的 72% 输出，独立调节仍用全量程。晨昏过渡时这些参数随灯渐变。验收页开场也用日光，通道量测用未滤色的白光基准。

正式复测整套日光基准时用 `verify.py` 跑 T6.1，并用 `lighting.py --save-ref` 另存九缸全机位。与旧参照比较会出现预期差异，保留原图，后续用 `--ref` 对照同版日光。具体命令见下方开发与验收流程。

## 容易踩的坑

- 桌面壳一启动就退出、没有任何提示（代码 0x80000003）：看 `icacls node_modules\electron\dist\electron.exe` 里有没有 `Low Mandatory Level`。AI 工具的沙箱会给整个项目目录加这个标签，exe 就以低权限运行，Chromium 起不来。`shell/start.cjs` 会打印恢复命令；重装 `node_modules` 后要再执行一次。
- 缸内物件加在 `tank.group` 上，`createImages` 之后才加的不会出现在画面里（只有影子）。
- 会动的物件放 `DYN_LAYER`；静物移动后要调 `lamps.invalidate()` 重画静态阴影。
- 一次绘制最多 8 个顶点缓冲，逐实例数据要并进交错缓冲（见 `fish.js`）。
- 半分辨率 pass 取全分辨率纹素时，用 `uv * res - 0.5` 取整。直接取整会落在边界上，出现横条。
- 首帧前会先空走两帧来编译着色器，之后状态全部退回。给 `pipe.render` 里加新的跨帧状态时，也要能退回（`main.js` 里 `warm` 那一行），否则正式第一帧会变。`?nowarm` 可关掉预编译做对照。
- 跨水线的物件目前会在水线处被拉伸，因为折射按顶点是否在水下判断。

## 开发与验收流程

精修独立版鱼种时，参看[桌面鱼种精修指南](../docs/desktop-fish-iteration.md)。其中整理了琉金迭代时的实拍对照、常见破绽和同机位复查方法。

日常只回答一个问题，**坐在屏幕前能否看到这次修改改善了鱼缸**。先看正常速度、正常距离下的画面。只为解释具体破绽再做微距、通道剥离或精确量测。一次改动选下面一行即可。

| 现在要看什么 | 在 desktop 目录运行 | 看完就能决定什么 |
| --- | --- | --- |
| L0 光照、折射、水面、曝光、通用着色器 | `npm run smoke` | 校准缸中灰阶、色卡、跨水线标柱、焦散是否正常 |
| L0 一种鱼的造型、贴图、透明鳍 | `npm run smoke -- clown --turn` | 正面、斜面、侧面、尾后、背、腹六格里轮廓和材质是否自然。可换 `cardinal`、`angelfish` 等鱼种 ID，`--base` 指定改前目录，`--ref` 拼上实拍，`--coat` 换花色 |
| L1 一批改动已完成，或涉及造景、遮挡、鱼群 | `npm run smoke -- --scene reef` | 选受影响的一口真实缸，看主机位中是否融入环境。加 `--motion` 看半秒内三帧的变化 |
| L1 界面或操作 | `npm run dev` 后打开真实缸，操作改过的控件 | 检查实际玻璃背景、输入和布局。只改界面无需跑鱼和光学 |
| L2 定稿或明确的高风险改动 | 按下方索引选择 `check.py` 的真实缸检查 | 只跑相关专项。整版签收再汇总九缸画面、4K 性能和抗闪烁 |

**怎么审。** 画面正常就继续开发。发现问题只记场景、视角或动作、看见的破绽，修后回看同一镜头。改尾鳍先看目标鱼，改抢食直接在原缸复现，改灯光先看色卡再看受影响的缸。无需每次重测所有鱼、做十档速度扫描、提交全套剥离图或安排独立打分。三帧拼图只用于扫视，判断穿插、抖动、拖尾要回看片段或连续帧。正式签收的阈值、历史评分、许可和安全检查保持原样。

**怎么跑。** Windows 下安装仓库根目录的 npm 依赖，Python 需要 numpy、Pillow、Playwright，机器上需要支持 WebGPU 的 Chrome。PowerShell 用 `npm.cmd`。工具复用 5195 上的 Vite，没有时自动临时启动。调试页和显卡排队沿用下方常驻机制，追加 `--fresh` 可强制新开。输出在 `../.tmp/smoke/<目标>/<时间>/`。先看 `view.png`，同一 URL、机位与 GPU 下对比上次成功帧，任一通道差值超过 8 的像素计为变化，有变化才生成左旧右新的 `compare.jpg`。变化比例仅供定位。另有 `metadata.json` 和按需生成的 `motion.png`。失败返回非零，预览不读写正式验收缓存。

**测试缸只限开发服务。** `npm run dev` 后可打开[光学校准缸](http://127.0.0.1:5195/?scene=gym_optics)或[单鱼缸](http://127.0.0.1:5195/?scene=gym_fish&species=angelfish)，追加 `&freeze=1` 定格。两个缸共用无框缸、常量色室内材质和程序化环境。光学缸无需生成桌面资产。单鱼缸只需指定鱼的成品，默认宝莲灯，交互时原地摆尾。鱼的贴图压缩、实际灯光、水波、折射、GI、TAA 和景深保留。L0 取图锁定 960×540，定姿渲染四帧后读取成片和线性缓冲，再关焦散或隐藏鱼做对照。L1 用真实资产、主机位和 32 帧模拟。测试缸不进九缸菜单、正式构建或验收缓存，不能据此判断最终色调、群游、抗闪烁和性能。

流程借鉴 [Unreal Engine 的快速冒烟和内容压力测试分工](https://dev.epicgames.com/documentation/en-us/unreal-engine/automation-test-framework-in-unreal-engine)与 [Unity 的固定场景、相机和参考图测试示例](https://github.com/Unity-Technologies/Graphics-Test-Framework-Examples/blob/master/Assets/Tests/GraphicTest.cs)。这里把可见变化交给人判断，自动阻断仅用于明确的技术故障。

两端的启动、内存、界面取图和故障注入共用 [experience.py 操作说明](../docs/reference/toolchain-tests.md#同机对照与异常测试)。`load.py` 通过真实换缸按钮测冷、热加载和首次操作。`perf.py` 的分项差值会受到其他通道影响，其中 `gbuffer` 只去掉缸内折射像，缸外物件仍然绘制。

### 真实缸复核与专项诊断索引

按问题选用。下表各项相互独立，耗时沿用早期实测，随硬件和缓存状态变化。

| 什么时候 | 跑什么 | 用时或输出 |
| --- | --- | --- |
| 需要指定相机或渲染通道 | `shoot.py`、`fishshot.py`、`fishmove.py`（走常驻页面，见下） | 没改代码约 2.6 秒，改了代码约 9 秒 |
| 查鱼的特定角度 | `python -X utf8 tools/fishshot.py <目录> --ids cardinal --fish cardinal:2 --kinds side,mouth,tail,belly --make --sheet` | 合成加四个机位，宝莲灯约 7 秒、鳑鲏约 12 秒。`--coats 0,3 --base <改前目录>` 逐个花色拍，并拼改前改后。`--ref 实拍.jpg` 拼上实拍，`--sway` 让鱼慢转，比改动处的帧间跳动，每个花色多几秒 |
| 追查网格与贴图 | `python -X utf8 scripts/fish/measure.py cardinal bitterling --sheet`：只读网格与贴图，对照扫描 / 照片与文献（F2.1、F2.2 鳍条与膜厚、F3.1、F3.2、F3.4） | 不开页面，几秒一种 |
| 定位渲染问题 | `python -X utf8 tools/fishgate.py cardinal`（鳑鲏加 `--scene ashy`）：灰鱼对灰球、关灯与减半、转身色变、眼睛视差、白底黑底鳍缘、贴玻璃、最大弯曲、个体差异（F2.2、F2.3、F3.3、F4.1、F4.2、F5.1、F5.2）。`--only light,rim` 只跑几项；`--bad` 用同一把尺子量故意做坏的版本，每条都必须抓住 | 结果与图在 `.tmp/fish/<种>/gate.json`、`gate/` |
| 检查鱼游开后的历史残留 | `python -X utf8 tools/fishmove.py ../.tmp/鱼后背景 --scene ashy --id goby --history --fresh`（桌面服务默认 5195），十档各测一次静止背景重露。`exposed` 是上帧含运动且当前 3×3 速度全零的像素数，`missed` 是未从第 1 帧重积的数量。另报 `slow` 与 `slowMissed`，指九宫格有运动、最大速度低于 0.25 px/帧且上一档下界超过该最大速度两倍的候选点及漏清数。静止重露合计无样本或两类任一漏清返回非零，仍须按 F5.3 另查边缘残影 ≤ 4 px 和网点 ≤ 6 级。JSON 的 `ghost` 和 `noise` 保留原始精度，判定前不取整。加 `--pair` 会按相同抖动相位再走一遍无鱼画面，报 `nofish`（无鱼也有的差异）、`synced`（对同步无鱼）和 `fishTrail`（同时不同于冻结与同步两张无鱼图，才算鱼留下的）。这三项只作归因，不顶替 `ghost` | 4K，保留参照图和 JSON |
| 看整缸的动态 | `python -X utf8 tools/film.py <输出.mp4> donha --amp 0 --zoom 1.45 --sec 75 --feed 60`，机位不动、缸占满画面，第 60 秒撒食 |
| 鱼的习性不对劲，先看数 | `python -X utf8 tools/habit.py`（巡游：离底、间距、快慢、掉头、仰俯、摇头和急转、鳍）或 `habit.py feed`（吃掉几粒、剩几粒），只跑模拟，九缸约两分半 |
| 需要连续动作或阶段审片 | `python -X utf8 tools/fishclip.py <目录> --id cardinal`（鳑鲏加 `--scene ashy`）跟拍一条鱼，录巡航、急转、抢食各 3 秒，加 `--measure` 只量身轴仰俯角和吃食效率；四视角与通道图用 `fishshot.py --kinds side,top,front,backlit --views albedo,normal,roughness,transmission` 拍（规格 4.2） | 1080p60 视频，每种约 1 分钟 |
| 要看鱼贴玻璃、穿过明暗交界（规格 T5.2、T6.3） | `python -X utf8 tools/fishevent.py <目录> glass --scene classic --id cardinal`，第二个参数换成 `light` 看穿影；鱼不肯靠近玻璃时加 `--feed`，往前玻璃边撒食引过来 | 先空跑一分钟找时机，再跟拍 4 秒，并量轮廓黑线、双影、鱼与背景的明暗。只报数和出图，结论由人看。一段约 2 分钟 |
| 多机位或裁切复核 | `python -X utf8 tools/check.py quick [场景]` | 一缸约 28 秒（合并开页前 51 秒），九缸约 1.9 分钟 |
| 灯光或面板专项 | `python -X utf8 tools/lighting.py --scene reef`（`--only L2.1,L4.1` 只跑几条，`--save-ref` / `--ref 目录` 比默认画面）；`python -X utf8 tools/lightpanel.py --scene reef` 操作面板，`--day` 另走完 60 秒预览 | 灯光条款 L1–L5，约 1.5 分钟；面板约 30 秒。两个都要先开着页面服务（`--port`） |
| 真实缸全条款签收 | `python -X utf8 tools/check.py full`，哪条过期跑哪条 | 一缸约 1 分钟，九缸全跑约 5.3 分钟 |
| 改动可能拖慢渲染，先摸底 | `python -X utf8 tools/check.py perf --top 3 [场景]`，只测最慢的 3 个机位，不记缓存 | 一缸约 20 秒，独占显卡 |
| 定稿 | `python -X utf8 tools/check.py perf` | 独占显卡，逐缸跑场景机位和各鱼种的八个特写 |
| 改了 TAA、后处理、着色器、水草或颗粒，当次就跑 | `python -X utf8 tools/check.py flicker --fast` | 三缸约 45 秒，九缸都能跑。桌面版改前对改后，自动挑代码受影响的缸，超过三口只跑经典、水草、珊瑚三口代表缸，其余列名留到定稿。基准默认是 HEAD，源码没有未提交的改动时取上一个提交，`--base 提交号` 可指定。报“可疑”时打开给出的连续帧图，上排改前、下排改后。鱼的动作改了就只能比全屏统计，输出会注明。只改素材时代码没变，不会自动挑缸，改用 `fishshot.py --sway`。只作提示，不记缓存，不能当签收 |
| 动过鱼、水草、颗粒、着色器、TAA 或后处理，定稿时 | `python -X utf8 tools/check.py flicker` | 一缸 10–28 分钟，九缸三路并行约 64 分钟（2026-12-22）。悠然缸的孔雀鱼、园林缸的兰寿没有网页版旧模型，开跑前就报缺，没有结论。固定和环绕都逐组三帧算光流。日常定位可设 AQ_FLOW_STRIDE=5，抽样不记正式结果 |

- `check.py` 自己打快照、起服务、三路并行，测试期间可以继续改源码。没改到的缸直接沿用上次结果：只改一口缸，其余八缸不重跑；只改注释，什么都不重跑。改公共代码时 `quick` 只跑经典、珊瑚礁、岩组三口代表缸，其余留给 `full`。
- 资产也按缸算：改一件只有珊瑚礁用的珊瑚，只有珊瑚礁要重测；改共享室内资产会影响九缸，改鱼模型只影响加载该模型的缸。名单由 `tools/scene-assets.mjs` 从 `sceneAssets(def)` 与缸型的 `surfaces` 导出。加载资产只走 `assets.js` 与 `main.js`：别处出现加载器、名单导不出或目录对不上，就退回按全部资产算；页面实际请求了名单外的资产，那次结果不记缓存并打印出来。
- `quick` 保留为多机位复核，在新开的页面上先取图，再退回开场状态跑全机位 T6.1，只开一次页。T6.1 与 `full` 里的是同一条，结果互相沿用。
- 自然水域没有缸、柜、灯架和墙，漏光、反弹、灯带半影、水线、缸面波纹这些条款没有可测的东西。`check.py` 对它只取图、跑 T6.1 和零穿模，不算作豁免。
- 汇总分三类：**通过**、**已知豁免（已核验边界）**、**新增未过 / 出错（阻断）**。默认只有第三类返回 1；加 `--strict` 按原始条款全绿才返回 0。`--plan` 会列出要跑的项和沿用结论的分类。
- `quick` 给出四机位拼图 `.tmp/check/<场景>.jpg` 和每个机位变化的像素比例。变化是 0 的图不用看；不该变的机位变了，就是误伤。
- 一次攒几处改动再测，别改一行测一遍。同一缸的多个机位写进一条命令，页面只开一次。
- 显卡排队是自动的：取图、验收各占一个槽，性能测试等别人都停下再独占。锁在主检出的 `.tmp/locks/`，各 worktree 和沙箱里的 agent 共用，不要改回系统临时目录。不要再手工套 `slot.py`，也不用人为错开时间。
- 完整的 `check.py perf` 自动给 `perf.py` 加 `--fish`。场景机位照常记录在 `data`，`fish.views` 按鱼种和规格 4.1 机位另记预热 60 帧后的 240 个间隔。用正常帧循环固定被拍个体，保留同伴，沿用中位 ≤ 12.0 ms、P95 ≤ 16.6 ms。`fish.textures` 按实载的 GPU 纹理去重，逐级计算包括末级压缩块的字节数，单缸上限 300 MB（十进制），不含驱动分配对齐。`--top` 只测原场景机位。
- 性能开测前先看环境（`tools/quiet.py`，可单独运行）：显卡核心或显存带宽占用超过 15%、处理器占用超过 35%、当前供电方式下处理器限频、有 Blender / ffmpeg / Electron 等重负载进程，都会在约 3 秒内退出并写明原因；读不到数据也算不安静。测完再看一次，中途变忙同样作废。普通浏览器不按进程名拦，靠占用率兜底。`--allow-dirty-env` 可以硬跑看个大概，`perf.json` 里 `eligible` 恒为 `false`，`check.py` 不记缓存并归为阻断。
- 性能默认只测正式循环。超标要查原因时，先用 `perf.py --ablate --cams <机位>` 看哪个环节、哪类物件占时间，再用 `perf.py --modes official,manual,gpu`。
- 派并行任务按文件划界；每个任务只看自己的目标，合并后按风险统一复核。审查意见攒齐一轮再改。

### 常驻页面

验收用的调试接口：`__dt.set({ plain:1 })` 把重做过的鱼换成 18% 灰素模（2 = 连鳍也拿掉）；`__dt.gauge('ball', { p, r })` / `__dt.gauge('card', { p, w, h, glow })` 放灰球或白 / 黑底板，`null` 收起，只在验收页（bare）有；`await __dt.posed(id, { amp, bend, cyc, flap, … })` 在显卡上按渲染同一段步态代码摆姿态，读回模型坐标的顶点。

`smoke` 与调试取图不用每次开浏览器：`tools/live.py` 让一个 Chrome 一直开着（端口 9333，`AQ_LIVE_PORT` 可改），各工具连上去接着用。

| 改了什么 | 页面怎么办 |
| --- | --- |
| 没改 | 退回开场状态，直接拍 |
| 只改了某种鱼的素材 | `__dt.swapFish` 只换那条鱼的贴图和网格；体形、图集尺寸、步态参数变了会牵动碰撞与着色常量，仍整页刷新 |
| 代码、别的资产；上次出错；用过 `--js` | 整页刷新 |

- 三种情况都与新开一页逐像素相同（2026-12-17 实测，最大差 0）。靠的是 `__dt.mark()` / `__dt.reset()`：鱼群模拟、随机数、相机、灯影、GI、水面一起退回。以后给每帧循环加新的跨帧状态，也要能在 `reset()` 里退回。
- 不做模块热更新：改着色器总要重建管线，热替换容易留下旧状态，图就不可信，而整页刷新只要约 6 秒。
- 验收与性能测试不走常驻页面，照旧新开干净页面，开跑前会先关掉它让出显存。怀疑常驻页面时加 `--fresh` 对照；手动关用 `python -X utf8 tools/live.py stop`。30 分钟没人用，页面自己清空。
- 鱼的合成脚本有 cv2 就用（`.tmp/stones/lib` 或系统里的），没有就走 numpy，慢一到两倍，结果只差舍入。

### 鱼类真实性 Phase 0

以下用于复现阶段实验。日常制作从上方 L0 / L1 开始。

[试制说明、复现与门禁](../docs/desktop-fish-phase0.md) · [九缸默认鱼单与重构批次](../docs/desktop-fish-realism-v2-spec.md#九缸默认鱼单)

九缸在用的 17 种鱼默认都是独立重建版。新工作区先生成资产。只更新中式两缸和悠然时，在 desktop 下执行 `npm run assets:fish -- koi gold ranchu guppy`。这四种鱼使用仓库内的程序化几何和图集，无需下载鱼模。源参数见 [ornamental.py](scripts/fish/ornamental.py)，花纹见 [ornamental_maps.py](scripts/fish/ornamental_maps.py)，鳞片和头瘤由 [scales.py](scripts/fish/scales.py) 生成，孔雀鱼单独用 [guppy_maps.py](scripts/fish/guppy_maps.py)。鳍条和五花琉金的色斑取自随仓库保存的 Nano Banana 3 材质样本。

神仙鱼、宝莲灯和另外十种原生鱼的体形与纹理从 Phase 4 实拍模型转印，参数见 [wild.py](scripts/fish/wild.py)，贴图见 [wild_maps.py](scripts/fish/wild_maps.py)。构建时若缺旧模型会先补做，新工作区因此需要 Phase 4 的素材。做法见[精修指南](../docs/desktop-fish-iteration.md#从旧版实拍模型转印重建)。

单独重建园林缸的两尾兰寿用 `npm run assets:fish -- ranchu`，六尾琉金用 `npm run assets:fish -- gold`。生成的 Blender 文件在仓库根目录的 `.tmp/fish/`，运行资产在 `desktop/public/assets/models/studio/`，均不入 Git。新工作区和公开构建默认使用程序步态，实拍巡游需要本机另备动作文件。

正常启动无需鱼类参数。加 `fishV2=0` 对照 Phase 4 模型，新工作区先用 `npm run assets:fish -- cardinal clown angelfish koi gold --legacy` 生成旧版。兰寿与孔雀鱼只有独立版。原三种样板可用 `fishV2=1` 查看早期版本，`fishV2=1&sculpt=1` 显式指定独立版。

### 金鱼实拍动作

园林缸的琉金和兰寿采用 B 方案，保留程序化网格、贴图和自主导航。开阔水域巡游时混入各自的实拍动作，急转、近障、追食、受惊时退回原步态。开发服务器、桌面壳和装好的程序默认读取本机 `.assets-src/ryukin-motion.bin` 和 `.assets-src/ranchu-motion.bin`，缺失或首帧不匹配时各自沿用原步态。用 `?scene=garden&ryukinMotion=0` 或 `?scene=garden&ranchuMotion=0` 单独关闭一种鱼的动作。

本机动作来自 [Kaiju Goldfish USA](https://kaijugoldfishusa.com/) 的琉金（`.tmp/carp/swim/8.mp4`，第 69 帧起）和[红白兰寿 RC08](https://kaijugoldfishusa.com/products/red-white-ranchu-4-in-body-261204_rc08)（`.tmp/amv2/ranchu-set/712.mp4`，第 676–766 帧，从 0 计）。兰寿全片 981 帧用于筛查动作，选段用 SAM 2.1 跟踪鱼体。各隔帧取 46 帧，用 Meta [ActionMeshV2](https://huggingface.co/facebook/ActionMeshV2) 驱动对应的项目网格。烘焙时剥离刚体位移和旋转，重算法线。该输出按 [FAIR 非商业研究许可](https://huggingface.co/facebook/ActionMeshV2/blob/main/LICENSE.txt) 仅用于非商业研究，源视频和动作文件均不随公开构建分发。

网格改动后旧动作失效，页面会退回程序步态，`build.py`、`smoke` 和浏览器控制台都会提示。造型定稿后重做一次，片段登记在 [motion.json](scripts/fish/motion.json)，环境要求见 [motion.py](scripts/fish/motion.py) 开头。选片和判断方法见[精修指南](../docs/desktop-fish-iteration.md#先重建参照再接入动作)。

```powershell
python -X utf8 scripts/fish/motion.py ranchu           # 导出网格 → 跟踪前景 → 生成动作 → 烘焙
python -X utf8 scripts/fish/motion.py ranchu --check   # 只看现有动作是否匹配当前网格
```

用 `tools/fishslice.py` 查白模、光学四联、关 TAA/景深竖纹和姿态。常规取图跟随桌面默认值。复测原版时设 `AQ_FISH_V2=0`，独立样板专项验收（含 `fishslice.py`）同时设 `AQ_FISH_V2=1`、`AQ_SCULPT=1`。该模式下 `fishmove.py` 要求 4K 十速 `--pair --history`，另判自身残影 ≤2.5 px、网点 ≤3 级和重露漏清为零。主机位缺少缓动样本时，自动在另三处各补十速重露检查，原机位十速保持不变。投喂要求窗口内有实际吞咽、接触时张口、吻端到饵料表面间隙 ≤0.02 体长。性能输出增加几何字节与纹理加几何的总量。样板模式下 `fishgate.py --only eye,glass,bend` 在独立取证目录写结果，眼部读前向混合后的线性图，贴玻璃轮廓包含透明几何。用 `fishclip.py --breath` 单录定姿呼吸。

公子小丑、神仙鱼、宝莲灯均有独立 Blender 试制版，场景分别为 `reef`、`planted`、`classic`。神仙鱼和宝莲灯按[独立重建说明](../docs/desktop-fish-phase0.md#神仙鱼和宝莲灯独立重建)生成。小丑鱼的生成方式见[纠偏实验](../docs/desktop-fish-phase0.md#独立小丑鱼试制)。礁缸默认使用海水与颗粒混合相函数。独立小丑与邻鱼按当帧姿态的球串分离，随后按原接触距离判吞咽。仅独立小丑的躯干和背、臀、尾鳍推开饵料。试制礁缸的浮料直径为 0.7–1 mm，沉底片保持原尺寸。接近浮料时小丑减速对准，侧向的颗粒沿口沿绕向吻前。小丑吸入的颗粒在 1/8 秒内保持原尺寸沿吻端进入口腔。建模脚本用 desktop 依赖中的 meshoptimizer 在离线导出时简化鱼体。请先在 desktop 下安装 npm 依赖，确保 Blender 进程能调用 node。眼眶和活动关节保留原顶点，写入运行时资产前重新检查简化后的面。建模脚本导出前检查躯干闭合、中性形态、分开与同时张颌掀鳃时的自交、胸腹鳍根、角膜穿插、尾鳍折返与两片尾鳍叶交叉。眼部量具同时保存成片和去前玻璃反射的线性读数，单独关闭体积散射仅用于归因。`fishclip.py --breath` 默认为侧面口部，另可指定 `--breath front` 或 `--breath belly`。鱼类门禁工具会补拍彩色俯视、仰视与正面，并在展开图上分别记录背腹中线的梯度和镜像差。前向鳍缘通过独立的部位标签取样，黑白底仍按原 2 像素范围验收。侧面固定机位的体侧、眼下色度记录在 `slice.json` 的 `colorPatches`，仅作观察。用 `fishslice.py 输出目录 --color` 检查 v2.1 白光下的输入输出色相、饱和度和粗糙度，追加 `--bad` 检查洗灰与单值反例。`fishslice.py` 另拍同机位背光 SSS 开关与透射层，神仙鱼记录每尾每帧最近邻距离的 P05。用 `python -X utf8 tools/finoptics.py sample 输出目录 --id clown` 采 4K 竖纹背板、玻璃、旧网点和糊膜对照。若旧鳍已近实心，保留原结果，在独立目录追加 `--old-half` 实拍旧管线半覆盖率反例。用 `fishslice.py --interfaces` 检查景深、水波、双镜像，以及前景鳍膜的位置和深度，用 `--steady` 记录青麒麟非砂面出生后连续五分钟的逐鱼结果。

### 鱼类工具的读数

`fishgate.py --only light` 需要四个位置各六个方向的亮度比都在 0.90–1.10，背向光照在缸内反拍。旧正面机位用 `--only light_original` 对照。`color` 同时保留屏幕分区和同一片皮肤的辅助读数，后者按反光贴图与正侧面权重配准。两者分歧时要检查转身遮挡和光源，保留原始结果。`vary` 按成品躯干展开图复核花纹。鳍条、眼轴和量测选项见[制作手册](scripts/fish/HANDBOOK.md)。

### T6.2 抗闪烁与桌面同内容对照

在 desktop 目录运行。正式检查默认测试经典混养、荷兰草缸和珊瑚礁。每个机位预热 60 帧，固定段的前 60 帧和完整 180 帧分开统计，两个 30° 环绕段分别用 60 和 180 帧。正式光流步幅为 1，分别覆盖 58 和 178 组三帧。用环境变量 AQ_FLOW_STRIDE 抽样时，只有原始差分仍逐帧统计，抽样结果不写入正式验收缓存。

1. 改前、改后分别运行 `python -X utf8 tools/check.py flicker classic --force`。记录两次 `../.tmp/check/runs/classic/verify/<时间戳>` 证据目录，保留其中的 metadata.json、verify.json 和三个 `cam_*.json.gz`。压缩包保存含预热的逐帧时间、机位及每条鱼前后两帧的 32 个实例分量。其他缸替换场景名。
2. 运行 `python -X utf8 tools/compare_flicker.py <改前目录> <改后目录>`。只读两次桌面成片的统计。检查场景、尺寸、浏览器、显卡、OpenCV、种子、步长、预热、桌面 public/assets 内容及各机位逐帧的时间、相机、鱼种、实例矩阵与步态摘要。输入不符、缺段、抽样、运行出错或有一段未达标均返回非零。换鱼或更换素材后，需让两版使用同一批新内容重跑。不要拿本次新结果自动覆盖改前参照。
3. 对照使用原规则，固定段看原始值，环绕看各自光流补偿值。跳变占比须低于 1%，且 P99 不高于改前。原 WebGL 对照仍独立判定，verify.json 里 T6.2 的 lacks、standins 显示回放缺鱼和替身。外层缓存含网页版和抽样参数，内层缓存按机位保存压缩的 WebGL 残差及回放信息，每缸每机位只保留一份终验和一份抽样。命中时直接读回，不再渲染网页版。

需要分离仿真差异时，先保留独立模拟的两次原始结果。对当前构建运行 `python -X utf8 tools/verify.py ../.tmp/locked T6.2 --scene classic --port 5195 --replay <改前目录>`，再用 `compare_flicker.py` 对比。改前目录必须有完整回放，且场景、环境和素材一致。程序先核对文件摘要，再核对绘制时重新读出的姿态、机位与时间。锁定姿态只用于诊断渲染，不能证明两个版本的仿真一致。

`check.py flicker` 默认加 `--match-fish`，单跑 `verify.py` 时自己加（可与 `--replay` 合用）。独立的本地 WebGL 测试页会加载桌面鱼网格和底色，回放相同数量、位置、朝向、大小和步态。回放页解除主相机的手动缩放距离上限，以免睡莲池塘和林间小河的远景被拉近。逐帧时间差仍须 ≤ 1e-6 秒，机位偏差仍须 ≤ 1e-5。网页仍用自身的变形公式、材质与造景，不等同于两次桌面成片自比。鱼单不全会报错，`metadata.baseline.roster` 记录模型与数量。不加时旧版少画新鱼，基线偏低，结果只作参考，登记的豁免也不适用。

每段的 `diagnostics` 同时记录桌面 current 和网页 baseline 的光流有效覆盖、共同有效区分数与共同区域判定 commonPassed（无交集时省略）。invalidJumps 是跟踪失败区内的原始跳变数，shareOfJumpsExcluded 是它占全部原始跳变的比例。光流无效可能源于遮挡或配准失败。固定段也给补偿结果供归因。local 标出 64×64 屏幕块的最高跳变占比、左上角像素坐标和同一块连续达到 1% 的最长组数。帧号从 0 起，指三帧中最后一帧。原始片段 JSON 保留逐组记录。这些诊断用于定位回看，不能证明运动就是闪烁，也不能替代正式门槛。

### 已知豁免

登记在 `tools/waivers.json`，精确到（缸，条款），依据见 [Phase 3 报告](../docs/desktop-phase3/README.md#条款)与[第三轮复审](../docs/desktop-phase3/review-gemini-5.md)。条款的阈值与 `passed` 一概不动，`verify.json` 里照样是未过；`waivers.py` 每次汇总都拿原始数据核验前提，有一项不成立就按新增未过阻断。

| 缸 · 条款 | 原因 | 前提（全部成立才算豁免） |
| --- | --- | --- |
| ADA 四缸 · T1.2 | 柜与缸同宽，没有外露台面 | 台面像素为 0；墙、影调光比例、悬空、加法贴片、墙面焦散按原条款全部达标 |
| ADA 四缸 · T5.1 | 三盏等距吊灯的倒影有空间周期 | 波面法线通过；反射的空间峰 ≤ 0.98（实测 0.928），时间上没有循环与重放 |
| 苔石山 · T5.3 | 镜头前的光柱晃动 | 只有 `cam_wood_root/p1` 未过；直射漏光严格为 0；亮度差 < 2.0/255（三轮实测 1.19–1.27） |
| 灰色山脉 · T5.3 | 半精度取整 | 只有 `cam_hero/wood` 未过；漏光 ≤ 2⁻²⁴；亮度差仍 < 1/255 |
| 锦鲤石庭、江南园林 · L2.1 | 橙红的鱼太饱和，单开绿灯时红反射表达不出来，依据见[水草灯对照](../docs/desktop-lighting/plant.md#检查) | 只有鱼未过；相加只少不多，且 ≥ 0.979（实测 0.983 / 0.980）；关掉窄带底色修正后各部位回到 ±1.5%；灯色对得上通道表 |

新增豁免要先有审查结论，再写规则与「越界必须阻断」的测试。经典混养、荷兰草缸的两条 T6.2 在 2026-12-23 重测时 12 段全过，用户同意删掉；规则 `flicker_segments` 和它的测试留着备用。

单种鱼的例外（F2.3、F3.3、F5.3）登记在 `scripts/fish/species/<种>.json` 的 `exempt`，由 `fishgate.py` 与 `fishmove.py` 核验，规则见[规格 5.4 节](../docs/desktop-fish-realism-spec.md)。`fishmove.py` 现在会判残影 ≤ 4 px，超线返回非零；登记过的鱼要加 `--pair` 才能核验例外。

单项工具（都在 `tools/`）：

```bash
python tools/shoot.py <目录> all --scene reef   # 各缸机位在 tools/cams/<场景>.json，没写的沿用 cams.json（池塘的镜头不许下水，要自己写全）；--view albedo|normal|roughness|indirect 出通道图
python tools/verify.py <目录> [项,项]           # 规格里可量化的条款；--self-check 验证检查本身能抓住反例
python tools/perf.py <输出目录>                 # 4K 帧耗时
python -X utf8 tools/load.py                    # 切缸与加载耗时、首次操作的卡顿；九缸两轮约 4 分钟，独占显卡
python tools/quiet.py                           # 现在的环境能不能测性能
python -X utf8 -m unittest discover -s tools    # 工具自己的单测，也随 Vitest 跑
python tools/passes.py cam_hero                # 逐 pass 分项
python tools/film.py <输出.mp4> <场景>          # 10 秒环绕视频，一段约 34 秒，三段同时录共 52 秒
python -X utf8 tools/shader_lookup.py "焦散"    # 离线检索 1,000 份 GLSL 图形学研究（支持中英文词条与 --group / --list-groups）
python -X utf8 tools/colorstats.py <渲染图> <实拍图>  # 输出亮度分位、RGB 均值、环形主色相角与饱和度差（smoke --turn --ref 默认输出，fishshot 加 --color-diff）
python -X utf8 tools/webshot.py <输出目录> --scenes classic,classic:1,reef,planted [--base <改前目录> --crop x,y,w,h --seq 8]  # 网页版确定性拍图对照（固定种子+冻结 rAF/Date.now+等贴图就绪+renderAudit）
```

画质升级宣传片（都在 `tools/promo/`，4K 60 帧，分镜在 `shots.json`，时间表在 `plan.py`）：

```bash
python -X utf8 tools/promo/clips.py [镜头名] [--still]    # 拍素材；带 old 的镜头会用同一机位、同一帧的鱼再拍一遍网页版
python -X utf8 tools/promo/score.py                        # 配乐，公式合成，没有外来素材
python -X utf8 tools/promo/cut.py <输出目录> [--at 秒,秒]  # 剪辑与字幕；--at 只出静帧预览
```

竖屏短片“一粒光”（26.3 秒 1080×1920，[导演阐述](../docs/promo/一粒光/导演阐述.md)）。运镜、光点路线、焦点和灯光都在 `light_shots.py`：

```bash
python -X utf8 tools/promo/cine.py reef --draft            # 小样；--track 只记鱼位，--at 1.2,3.5 出高清静帧，--contact 8 拍完自动出全片接触表
python -X utf8 tools/promo/review_kit.py contact <视频或帧目录> <输出.jpg> --every 8   # 全片接触表与静态段统计
python -X utf8 tools/promo/review_kit.py matrix <输出.jpg> --cols A,B,C --rows t0,t1 --files … [--crop x,y,w,h]  # 多方案×多时刻 Look 矩阵
python -X utf8 tools/promo/review_kit.py patch <原图> <重渲图> <输出图> --box x,y,w,h  # 局部 ROI 羽化替换 + 8×8 分块接缝检验
python -X utf8 tools/promo/review_kit.py breakdown <输出> --files <成片> <素模> <法线> --layers 成片,素模,法线 [--sweep]  # 像素级滑屏拆解
python -X utf8 tools/promo/cine.py reef --span 0,250 --n 96   # 正片按格号分段拍；pond 的 0–24 格用 --n 240，光斑才圆
python -X utf8 tools/promo/cine.py pond --span 117,294 --size 3200x1800 --n 12   # 横幅画面，放进屏幕里
python -X utf8 tools/promo/light_cut.py screen             # 拆成屏幕贴图并画上鼠标箭头
blender -b --factory-startup -P tools/promo/room.py -- ../.tmp/promo/film/screen ../.tmp/promo/film/room   # 房间那一镜，约 12 分钟
python -X utf8 tools/promo/light_score.py                  # 配乐版与只有环境声的版本；鱼碰光的铃声按 reef --track 记下的时刻落
python -X utf8 tools/promo/light_cut.py cut                # 合成出片；cut 帧号,帧号 只出静帧
```

拍片页面带 `?glow`：逗鱼光点会真的照亮周围。平时不带，着色器和画面不变。

界面短片“水族箱”（36 秒 1080×1920 60 帧，[导演阐述](../docs/promo/水族箱/导演阐述.md)）。带界面的正常页面配真的鼠标事件，时间一格一格推；鼠标怎么走、点哪里写在 `desk_shots.py`：

```bash
python -X utf8 tools/promo/desk.py classic --at 0,7.2,10    # 只看几个时刻的静帧；--draft 出 1080p 30 帧小样
python -X utf8 tools/promo/desk.py classic reef outdoor planted iwagumi donha yururi ashy pond lotus river stream   # 正片 4K 60 帧，可分几路同时录
python -X utf8 tools/promo/desk.py end cover                 # 片尾照片墙和横版封面底图，要用前面各场存下的照片，最后录
python -X utf8 tools/promo/desk_score.py                     # 配乐版与只有操作声的版本，时刻取自录制时的 json
python -X utf8 tools/promo/desk_cut.py cut                   # 合成出片；plan 看时间表，at 帧号,帧号 出静帧，cover 出封面
```

界面录像里不能用 Playwright 的 `wait_for_function`：它靠页面的动画帧轮询，而动画帧由录制器推进，会一直等到超时。
