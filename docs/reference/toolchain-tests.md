# 参考：工具链、CI 与测试分组

> 2026-12-18 从 CLAUDE.md 下沉（指令瘦身）。正文保留原英文措辞，只改了已过时的远程说明；CLAUDE.md 只留不可违背的规则与链接。测试分组或工具链变动时同步更新本页。

## CI, hooks, toolchain

- [Pages 工作流](../../.github/workflows/pages.yml) 在发往 main 的 PR、origin/main 推送和手动运行时，统一在 `check` 中检出一次，按顺序执行 `npm ci`、lint、类型检查、`npm test` 和 `npm run build`。每个 PR 使用独立的并发组，只读检查，不上传部署包。main 推送和手动运行才上传 `dist/` 并调用 `deploy`。
- A git pre-commit hook in `.githooks/pre-commit` runs lint → typecheck → test; `npm install` enables it via the `prepare` script (`core.hooksPath=.githooks`). Skip once with `git commit --no-verify`.
- Node: `.nvmrc` pins 24.12.0; `package.json` `engines` is `^22.12.0 || ^24.0.0 || >=26.0.0` (vitest's requirement); the workflow installs the `.nvmrc` version, and `tests/toolchain.test.js` checks that it satisfies both `engines` and vitest's own range.
- No formatter on purpose: the code uses a dense, shader-like style; don't mass-reformat files. ESLint enforces no unused vars, no empty `catch`, `prefer-const`, `eqeqeq` (smart).
- Type coverage: every tracked `src/**/*.js` carries `// @ts-check` + JSDoc (`jsconfig.json` keeps `checkJs: false`; the headers opt everything in). The header must be the **first line** — placed after an `import` it is silently ignored (that is how `school.js` went unchecked until migration phase 5; `tests/ts-check-header.test.js` now guards it). `@types/three` (matching the three version) and `@types/chai` are installed — without `@types/three`, checking pulls three's own JS sources and explodes. Tests and `scripts/` are not type-checked. When annotating: `f(/** @type {X} */ x)` is the correct param form; never write `[x=default]` for a plain default param (that is destructuring) and never double-wrap an already-parenthesized param list.
- `tests/import-cycles.test.js` forbids static import cycles inside `src/` and any `systems/` / `entities/` / `scenes/` → `ui/` import.

## Tests

- [2026-12-26 清理记录与 good tests 索引](test-audit.md)列出曾拦截的错误及取舍。Vitest 对每个执行的用例要求至少一次断言。遇到空集合先核对适用范围，别让用例空跑。
- `desktop-fish` 按合成硬景和距离场、实景扫描、编辑三个文件并行，共用 [鱼群构造和独立碰撞裁判](../../tests/fixtures/fish-world.js)。默认每组 1,200 步，扫描种子 1。完整模式运行 `FISH_FULL=1 npm test -- tests/desktop-fish.test.js tests/desktop-fish-scan.test.js tests/desktop-fish-edit.test.js`，每组 3,600 步，扫描种子 1 和 40，合成种子 3。未下载扫描资产时只执行可用的场景。

Unit tests (`tests/*.test.js`) cover utils, care, driftwood geometry, item reach, `Feeder`, fish pose baking, static merging, opaque sort, caustic waves, AO tiers, scene documents / store / presets, undo history, fish identity / steering / body axis, photo-fish gait, habits, backup, quality, tank bounds, weather, sky keys, reflection tiers, shadow fit — plus the migration guards:

- data safety: `backup-import`, `readonly` (zero writes from a read-only window), `readonly-version` (a newer-version scene save keeps care read-only too), `scene-switch` (failed persist stays on the old scene), `sw-cache` (缓存隔离、弱网与升级。使用虚拟时钟检查原版导航和断流时限), `arrival` (milestone fish at most once, recoverable);
- `desktop-tools` 调用 `python -X utf8 -m unittest discover -s desktop/tools`。未安装 Python 时跳过入口。按组检查 numpy、Pillow、playwright、OpenCV，缺少项目模块仍报错。Windows 文件锁仅在真正加锁时导入，模拟锁的测试可以跨平台执行。系统的 mbcs 编码检查仍需 Windows。
- structure: `import-cycles`, `toolchain`, `catalog` (锁定 19 个物种及顺序，逐个核对在用 GLB 和实际目录的来源), `model-fallback`, `fish-runtime`, `edit-session`, `render-gate`（暂停 / 对话框停渲：逐类输入变化都会重画、静止后 0 帧、反复开关对话框不留尾巴）, `frame-clock`, `time-random`;
- `school-trajectory` 逐步核对拆分前的 900 步精确哈希。ARM64 在这条用例里使用 `@clockwork2/engine/dmath` 的 sin、cos、atan2 对齐录制时的运算，所有架构另用原生数学跑两遍，核对原始采样、计数、事件和复现性。缺少 [基准文件](../../tests/fixtures/school-trajectory.json) 会报错。禁止为了通过重构而重录，若确实要改行为，由负责人以 `UPDATE_FIXTURE=1` 单独提交。
- first-visit samples: `samples` (every sample decodes, stays within its size budget and records the SHA-256 of its current original; the inline list in `index.html` matches the default scene) and `media-queue` (download order, stall release, idle);
- rendering without WebGL: `post-chain` (real passes + a drawing-free renderer, read/write audit incl. a negative case) and `shader-anchors` (every `onBeforeCompile` anchor still matches three's chunks), using `tests/fixtures/shader-env.js` (canvas/document stubs, fake renderer).

Browser globals are stubbed per test with `vi.stubGlobal` (`localStorage`, `addEventListener`, `document`) — vitest restores them between tests, so stub in `beforeEach`. Three.js geometry/material construction works in Node; modules that need a real canvas or WebGL (`fish/textures.js`, caustic texture generation) stay out of unit tests or go through the shader-env stubs.

## Running unbundled

`npm run dev` at the repo root starts the desktop tank (`desktop/vite.config.mjs`, port 5195); the WebGL app is `npm run dev:web`. `npm run build`, `preview`, `serve` and the Pages deployment still target the WebGL app, because the 1.5 GB desktop assets are not in Git.

`npm run serve` serves `index.html` and `src/` unbundled; bare `three` imports resolve through the `<script type="importmap">` in `index.html`, which points at the jsDelivr CDN (needs network). Vite ignores that importmap path and bundles the local `three` dependency. If you change the Three.js version, update both `package.json` and the importmap.

## 同机对照与异常测试

在仓库根目录运行。每个版本用一个新的空目录保存两端生产构建，保留旧版本以便复核。Windows 需要本机 Chrome、支持 WebGPU 的显卡、桌面资产和 Python 包 `playwright`、`psutil`、`numpy`、`Pillow`。全套桌面检查另按[桌面流程](../../desktop/README.md#开发与验收流程)准备。

```powershell
$dest = '.tmp/experience-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
npm.cmd run build -- --outDir "$dest/web"
npm.cmd --prefix desktop run build -- --outDir "../$dest/desktop"
foreach ($app in 'web','desktop') {
    python -X utf8 desktop/tools/experience.py $dest shots --app $app
    python -X utf8 desktop/tools/experience.py $dest exercise --app $app
    python -X utf8 desktop/tools/experience.py $dest faults --app $app
    python -X utf8 desktop/tools/experience.py $dest perf --app $app --runs 5
}
python -X utf8 desktop/tools/experience.py $dest context --app web --size 1280x720
python -X utf8 desktop/tools/load.py "$dest/load" --build "$dest/desktop"
```

- `shots` 默认 1920×1080，`--size 390x844` 可另存竖屏。固定机位、步长和取图时间，不用于性能结论。网页版总从空白存档的经典混养开始。`covers --app web` 依次切换每个预设，只导出应用本身保存的缩略图。
- `exercise` 走真实页面，覆盖工具栏、键盘、快速开关与跨尺寸重绘。网页还会在第一次安装离线包后切断本地资源服务、重载、检查预设图和模型，然后恢复服务并测试并发切景、滚动菜单、场景增删、放弃编辑和预设恢复。`faults` 只向测试页注入加载或绘制故障。两者有断言失败或意外页面错误时返回非零。
- `context` 在经典混养、林间小河、切回经典混养和未保存的造景中依次丢失并恢复 WebGL 上下文，暂停同机位取图。检查环境光立方贴图顶面、贴图释放监听数量、编辑文档和 WebGL 错误。
- `perf` 使用独占显卡和环境检查，默认网页 1920×1080 极致，桌面 3840×2160。每次新开一个浏览器配置，记录从导航到首帧 GPU 完成的时间，等 5.5 秒后在自然循环测 360 个提交间隔。吞吐量按 1000 除以平均间隔毫秒数计算，不能当作显示器实际刷新率。私有提交量把本次 Chrome 进程树各进程私有字节加总，取三次的中位数，独立显存另计。随后才强制回收并记录 JS 堆。
- 网页版光学/材质改动对照优先用 `python -X utf8 desktop/tools/webshot.py <输出目录> --scenes classic,classic:1,reef,planted [--base <改前目录> --crop x,y,w,h --seq 8]`：自动覆盖 `Math.random` / `Date.now`、在首帧 `__aqReady` 后冻结 `requestAnimationFrame`、等全部模型与贴图就绪后再步进固定帧数并跑 `renderAudit()`，配合 `--base` 生成对照矩阵与 `colorstats.json`。
- 桌面 `load.py --build` 对指定的生产构建做两轮换缸，测真实界面选择到首帧 GPU 完成的时间，并核对场景 ID。省略 `--build` 时沿用源码快照。对照两版时，`load.json` 的 `indexSha256` 应与对应版本的启动记录一致。
- 每一批输出到独立带时间的目录，`run.json` 有环境信息，`1/sample.json` 等保留单次数据。只有 `perf` 批次的 `eligible` 为真时才用于对照，分别取两批的中位数。`profile` 用于解释耗时，开着采样器的读数不参与对照。`check.py perf` 仍负责桌面多机位和鱼种特写门槛。
