# Aquarium 工作约定

Three.js 0.180.0、原生 ES 模块、Vite，支持离线运行。注释和交接用中文。用户当次明确要求优先。

## 开始与接手

- 非琐碎改动前，简述目标、范围和完成条件。每项条件对应一条命令、可复现的操作或一组对照图。简短问答、只读检查无需建档。
- 先看 `git status --short --branch`，区分已有修改和本次工作。多人同时写时划清文件范围，公共入口由一人整合。保留他人改动。
- 长任务在阶段切换或遇阻时，更新本机 `.tmp/PROGRESS.md` 中自己的任务段，写明基准、已验证事实与证据、失败尝试、下一步。接手先对照当前文件核实。该文件不入 Git，跨机器交接另附可共享的报告。
- 同一失败连续出现两次，暂停原方法，记录预期和实际差异。先缩小复现范围或改变假设，仍受阻时说明缺口，继续独立可做的部分。
- 遇到重复踩坑，优先在相关任务中补一个能复现问题的测试或检查。先复用现有工具，验证能发现错误且正常流程仍可通过，再考虑扩大范围。

## 按需查阅

- [设计与验收](DESIGN.md) · [架构与分卷索引](ARCHITECTURE.md) · [工程约束与命令](CLAUDE.md)
- [渲染](docs/reference/modules.md) · [鱼群](docs/reference/fish-pipeline.md) · [造景编辑](docs/reference/scenes-editor.md) · [主循环](docs/reference/main-loop.md) · [调试接口](docs/reference/debug-hooks.md)

## 验证与交付

- `src/**/*.js` 第一行写 `// @ts-check`。[类型检查配置](jsconfig.json) 按文件启用，在 import 后补写会漏检。[首行测试](tests/ts-check-header.test.js) 随 Vitest 执行。
- 修缺陷先复现，再跑针对性测试。代码交付前运行 `npm.cmd run check`（lint、类型检查、测试、构建）。保留现有检查和阈值，禁止为通过重构测试重录 `tests/fixtures/school-trajectory.json`。
- 画面改动要亲看同机位、同画质、同光照的改前改后图。动态问题查连续帧。性能测试解除固定步长，等截图和其他重负载结束后再采样。
- 按完成条件列出证据和未验证项。复核他人交付时核对实际变更和原始结果。提交、推送、发布按用户授权范围执行。
