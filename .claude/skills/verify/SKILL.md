---
name: verify
description: 在真实画面里确认水族箱的改动。按改动类型选一条最快的检查，说明看哪张图、什么算通过。改完 desktop/ 或 src/ 的画面、鱼、灯光、界面后用，提交前也用。
---

# 验证改动

回答一个问题：坐在屏幕前，能不能看到这次修改让鱼缸变好了，有没有弄坏别处。

这里只放一分钟以内的快检查。全量性能、完整抗闪烁和九缸签收，只在用户要求、定稿或改动直接影响它们时跑，用法见 `desktop/README.md` 的“开发与验收流程”。

已经通过、相关代码没再改的检查不重跑，直接引用那次的输出目录和结论。

## 选一条

先用 `git diff --stat HEAD` 和 `git status --short` 看自己改了什么。工作区里可能有别的会话的改动，只验自己的那部分。命令都在仓库根目录跑，PowerShell 用 `npm.cmd`。

| 改了什么 | 跑什么 | 看哪张图 |
| --- | --- | --- |
| 光照、折射、水面、曝光、通用着色器 | `npm --prefix desktop run smoke`，再看一口受影响的缸 | `view.png` |
| 一种鱼的造型、贴图、鳍 | `npm --prefix desktop run smoke -- <鱼种> --turn` | `turn.jpg`，先看正面和斜面 |
| 造景、灯光、鱼群、遮挡 | `npm --prefix desktop run smoke -- --scene <缸>`，涉及动态加 `--motion` | `view.png`、`motion.png` |
| 着色器、TAA、后处理、水草、颗粒 | 上面对应的一条，再加 `python -X utf8 desktop/tools/check.py flicker --fast` | 报“可疑”时打开它给出的连续帧图 |
| 桌面版界面或操作 | 用 `.claude/launch.json` 的 `aquarium-desktop` 打开真实缸，操作改过的控件 | 控件前后两种状态的截图 |
| 网页版（`src/`、`index.html`） | 用 `aquarium-web` 打开，操作改过的地方，查控制台报错 | 改动处的截图 |
| `src/` 里桌面版也引用的纯逻辑 | 相关的 `npx vitest run tests/<文件>`，再各看一眼网页版和一口桌面缸 | 两边的截图 |
| `desktop/tools/` 的验收工具 | `python -X utf8 -m unittest discover -s desktop/tools`，再把改过的工具实跑一次 | 工具自己的输出 |

- 缸名以 `desktop/src/scenes/index.js` 为准，鱼种 ID 用 `cardinal`、`clown`、`angelfish` 这类。
- 输出在 `.tmp/smoke/<目标>/<时间>/`，有变化时另有左旧右新的 `compare.jpg`，转身图是上旧下新的 `turn-compare.jpg`。
- 改了好几轮时，用 `--base <改前的输出目录>` 固定和改前比，否则只和上一次比。

## 什么算通过

1. 命令返回 0。黑屏、色卡错位、NaN、鱼没画出来，工具会自己报错。
2. 亲自打开图看过。返回 0 只说明没有技术故障，不说明好看，也不说明改对了。
3. 有改前图时逐处对照：该变的地方变了，不该变的地方没变。变化比例只用来找位置，不当结论。
4. 抖动、穿插、拖尾要看连续帧，单张图不算数。

看不出改善，或看出新破绽，就是没通过。记下场景、视角和看到的破绽，修完回看同一镜头。同一破绽两轮改不好，记录后告诉用户。

## 会误导人的地方

- 测试缸（光学校准、单鱼）不能判断最终色调、群游、抗闪烁和性能，也不能用于签收。
- 几条 `smoke` 依次跑，不要并行。它们会抢着起同一个开发服务，先跑完的还会把服务关掉。
- 怀疑常驻页面留有旧状态，或报 `connect_over_cdp` 超时，加 `--fresh` 重拍。
- 报 `WinError 740`：Chrome 被设成了“以管理员身份运行”，当前会话没有管理员权限。只给这条命令加环境变量 `__COMPAT_LAYER=RunAsInvoker`，不改系统设置。
- 工具单测报 `.tmp/stones/lib` 拒绝访问或缺 `cv2`，是目录权限问题，不算代码回归，但要在交付里写明没跑成。
- 显卡排队是自动的，别的任务占用时会等，不要去关别人的进程。
- 网页版在隐藏或后台页面里不推进模拟，截图前确认页面可见。
- 不为了通过去改阈值、`desktop/tools/waivers.json` 或 `tests/fixtures/school-trajectory.json`。

## 交付时写什么

跑了哪条命令、图的路径、看到的变化，以及没验证的部分。没跑就直说没跑和原因。
