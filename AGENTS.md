# Aquarium 工作约定

注释和交接用中文。用户当次明确要求优先。

## 开始与接手

- 非琐碎改动前，简述目标、范围和完成条件。每项条件对应一条命令、可复现的操作或一组对照图。简短问答、只读检查无需建档。
- 先看 `git status --short --branch`，区分已有修改和本次工作。多人同时写时划清文件范围，公共入口由一人整合。保留他人改动。
- 不运行 `git clean`、`git reset --hard`、`git checkout -- <路径>`、`git restore`、`git stash drop`。`_koi_build/`、`desktop/.assets-src/`、`desktop/public/assets/`、`.tmp/` 共约 4 GB 不在 Git 里，工作区里还可能有其他 agent 未提交的改动，清掉都无法恢复。要撤销自己的改动就按文件改回。Claude Code 由 `.claude/settings.json` 强制拦截，其他 agent 只有这一条约定。
- 长任务在阶段切换或遇阻时，更新本机 `.tmp/PROGRESS.md` 中自己的任务段，写明基准、已验证事实与证据、失败尝试、下一步。接手先对照当前文件核实。该文件不入 Git，跨机器交接另附可共享的报告。
- 同一失败连续出现两次，暂停原方法，记录预期和实际差异。先缩小复现范围或改变假设，仍受阻时说明缺口，继续独立可做的部分。
- 遇到重复踩坑，优先在相关任务中补一个能复现问题的测试或检查。先复用现有工具，验证能发现错误且正常流程仍可通过，再考虑扩大范围。

## 按需查阅

- [设计与验收](DESIGN.md) · [架构与分卷索引](ARCHITECTURE.md) · [工程约束与命令](CLAUDE.md)
- [模块速查与渲染](docs/reference/modules.md) · [鱼群与新增物种](docs/reference/fish-pipeline.md) · [造景编辑与新增物件](docs/reference/scenes-editor.md) · [主循环与设置项](docs/reference/main-loop.md) · [调试接口](docs/reference/debug-hooks.md) · [工具链、CI 与测试分组](docs/reference/toolchain-tests.md)
- [AI 生图 Nano Banana 3](docs/reference/nano-banana.md)（只走 agy-gemini-app）· [回放与固定步长](docs/回放与固定步长.md) · [源素材清单](docs/源素材清单.md) · [桌面版入口](desktop/README.md)
- 代码改动让参考文档过时时，同一次改动里更新对应页。

## 验证与交付

- `src/**/*.js` 第一行写 `// @ts-check`。[类型检查配置](jsconfig.json) 按文件启用，在 import 后补写会漏检。[首行测试](tests/ts-check-header.test.js) 随 Vitest 执行。
- 修缺陷先复现，再跑针对性测试。代码交付前运行 `npm run check`（lint、类型检查、测试、构建；PowerShell 下写 `npm.cmd`）。保留现有检查和阈值。`tests/fixtures/school-trajectory.json` 是拆分前录下的行为基准，不为通过重构测试而重录；确实要改行为时，由项目负责人单独一次提交重录。
- 画面改动要亲看同机位、同画质、同光照的改前改后图。动态问题查连续帧。性能测试解除固定步长，等截图和其他重负载结束后再采样。
- 先修工具：要反复跑的验证超过 2 分钟，先找出时间花在哪、提速，再继续迭代。
- 分层测试：改动途中只跑受影响范围的定向检查；全量、性能、抗闪烁和终验等代码冻结后统一跑一次。
- 桌面版按[开发与验收流程](desktop/README.md#开发与验收流程)做。迭代时从仓库根目录跑 `npm.cmd --prefix desktop run smoke` 看光学，调鱼加 `-- clown` 换成目标鱼种。改一批再用 `-- --scene reef` 看受影响的真实缸。以正常观看距离的可见问题决定返修，日常不做全套量具、盲审或九缸巡检。测试缸结果不能用于正式签收。
- 管住误报：首轮摸底就区分真回归、结构性不适用和口径偏差。后两类逐条登记原因、依据和可由机器核验的边界，越界即按回归处理；不改阈值，也不为边缘噪声反复重跑全量。
- 性能采样前确认机器空闲、没有限频、没有其他重负载；不干净就中止，别先测完再作废。
- 按完成条件列出证据和未验证项。复核他人交付时核对实际变更和原始结果。提交、推送、发布按用户授权范围执行；推送 `main` 到 `origin` 会直接公开部署到 GitHub Pages。
