# 项目架构决策

## 结论

项目需要开始模块化，但不需要立刻切换 React 或 Vue。当前更合适的路线是保留 Three.js 场景和现有 DOM UI，逐步迁移到 Vite + 原生 ES 模块；当模块数量稳定后再补 TypeScript。React/Vue 只在后续需要复杂表单、编辑器或多人协作 UI 时引入。

## 判断依据

- `index.html` 同时包含 HTML、CSS、Three.js 场景、鱼体建模、鱼群行为、灯光、喂食、图鉴和渲染循环，已经超过一次性原型的合理边界。
- 鱼类、水草、造景都会需要独立的资源注册、加载、创建、销毁和交互生命周期；继续追加到单文件会让改动互相影响。
- 现有 Three.js 场景已经能稳定运行，直接改成 UI 框架不能解决 3D 实体管理问题，也会增加迁移风险。

## 已落地的进度

历史条目（v1.5 → 2026-11-02，共 82 条）已按模块归档到 `docs/architecture/`：原文措辞、版本号与实测数据保持不变，每册内按原文件顺序排列。

| 分册 | 覆盖内容 | 条目 |
| --- | --- | ---: |
| [渲染与后期](docs/architecture/01-渲染与后期.md) | 着色器注入与焦散、后期链（水体合成 / 景深 / 泛光 / 调色）、画质阶梯与渲染尺度、灯光与画面质感、逐版本性能实测 | 31 |
| [缸体与外壳与自然水域](docs/architecture/02-缸体与外壳与自然水域.md) | TANK 尺寸与沙床、玻璃缸外壳款式、自然水域地形与水体边界、阳光与天空反射、底砂与沙面颗粒 | 10 |
| [鱼与鱼群](docs/architecture/03-鱼与鱼群.md) | 程序化鱼体与着色、GLB / 锦鲤模型接入与优化、Boids 转向与鱼群网格、个体身份与行为修正 | 25 |
| [造景物件](docs/architecture/04-造景物件.md) | 岩石 / 沉木 / 水草 / 珊瑚 / 园林与致敬水景素材的几何与材质贴图、材质共享与合批 | 22 |
| [场景文档与编辑器](docs/architecture/05-场景文档与编辑器.md) | scene-doc 结构与存档版本、预设与播种、机位与构图参数、造景编辑器、放置边界与钳制 | 8 |
| [系统与玩法](docs/architecture/06-系统与玩法.md) | 饲养 care 与亲密度里程碑、逗鱼光点、存档备份与健壮性、常识 / 生态标签 | 10 |
| [UI与交互](docs/architecture/07-UI与交互.md) | 图鉴与识鱼卡、Dock 与设置面板、界面重组、多窗口单写者与交互小修 | 7 |
| [工程化与发布](docs/architecture/08-工程化与发布.md) | 模块拆分与入口收敛、Vite 构建链、ESLint / Vitest / 类型检查、PWA 与 CI 部署 | 17 |

检索方式：先按上表主题定位分册，再在分册内按版本号（如 `v2.2.1`）或文件 / 模块名（如 `water-pass.js`）搜索。新增条目按上表归类追加到对应分册。

### 最近 10 条关键变更（新 → 旧）

1. **桌面版折射像细剔除**：水草、青苔分箱，鱼逐条剔除，窄边镜像不再画全缸；画面逐机位核对不变，苔石山全景省约 1 ms。→ [01](docs/architecture/01-渲染与后期.md)
2. **桌面版水下鱼体渲染修正**：鳍后背景跟着虚化，鱼鳍离远不再变实，水下掠射高光按水的折射率算，G-buffer 标识位区分鳍膜与鱼皮。→ [01](docs/architecture/01-渲染与后期.md) · [审片记录](docs/desktop-phase4/appearance.md)
3. **Agent 指令与权限**：`CLAUDE.md` 从 14 KB 压到 6 KB 并导入 `AGENTS.md`，模块速查与测试分组下沉到参考文档；新增 `.claude/settings.json`，把清工作区、重录轨迹基准做成拒绝规则。→ [08](docs/architecture/08-工程化与发布.md)
4. **桌面版鱼类重构（Phase 4，暂停，未签收）**：九缸按造景重选鱼种，扫描 / 照片两条素材管线配静态与渲染两套量具；22 种鱼已全部上缸并完成[终验](docs/desktop-phase4/final.md)，质量离理想状态还差得较多，鱼类优化先停。→ [03](docs/architecture/03-鱼与鱼群.md) · 规格 [5.4](docs/desktop-fish-realism-spec.md)
5. **桌面壳 F11 全屏**：改尺寸后同一帧先读后写的渲染目标绑到已销毁的纹理，导致闪退；默认菜单也绑 F11，按一次切两次。两处都已修。→ [08](docs/architecture/08-工程化与发布.md)
6. **桌面标杆收尾与切缸提速**：苔藓补上水线湿带，新增动态水线（T4.1）与六缸叶脉（T3.1）检查；首帧前并行编译着色器，换缸从 7–12 秒降到 5–8 秒，不再黑屏。→ [08](docs/architecture/08-工程化与发布.md) · [报告](docs/desktop-phase3/README.md#与鱼无关的收尾)
7. **桌面标杆（Phase 0–3）**：新增独立子工程 `desktop/`（WebGPU + TSL），九个室内缸全部换成扫描资产、分面折射成像与多反弹 GI。环境光用住家客厅实拍。2026-12-17 第三轮复审九缸全部签收；4K 全机位达标（中位 ≤ 11.3 ms）。现有 WebGL 版不受影响。→ [08](docs/architecture/08-工程化与发布.md) · 验收 [Phase 0](docs/desktop-poc-phase0/README.md) · [Phase 3](docs/desktop-phase3/README.md) · 进度 [规格 5.1](docs/desktop-tank-realism-spec.md#51-实际进度2026-12-17)
8. **沉木材质优化**：纵缝闭合，板根贴干壁下行再拱出，交汇处颜色与树皮连续，断口、水线湿痕、成簇苔藓与枝梢疙瘩一并处理。→ [04](docs/architecture/04-造景物件.md) · 验收 [报告](docs/wood-material-v2/README.md)
9. **造景第二轮（4 景）**：经典混养换上伸枝主木 `crownWood`，溪流露石有随流向的绕流水纹，太湖石洞眼贯穿并去橙，荷兰草缸补齐右前角。→ [02](docs/architecture/02-缸体与外壳与自然水域.md) · [04](docs/architecture/04-造景物件.md) · 验收 [报告](docs/aquascape-review-v3/README.md)
10. **13 景造景优化 v2**：自然水域重做岸线、远林和水色，新增倒木与青龙卧石，石材断面、礁脚、桥头接地和默认机位重调，13 个预设重排；钻洞按鱼体高核净空。→ [02](docs/architecture/02-缸体与外壳与自然水域.md) · [04](docs/architecture/04-造景物件.md) · 验收 [报告](docs/aquascape-review-v2/README.md)

## 后续拆分顺序

1. 把当前入口拆成 `src/main.js`、`scene/`、`entities/fish/`、`entities/flora/`、`entities/scenery/`、`systems/` 和 `ui/`。
2. ~~将鱼、水草、石头、沉木都统一为可创建/销毁的场景实体~~（v1.8 已完成造景部分：`scenes/catalog.js`；鱼的资源注册表已在架构迁移阶段 3 完成：`entities/fish/catalog.js`）。
3. ~~引入 Vite 开发/构建脚本，保留现有静态服务作为兼容入口~~（已完成）；后续视需要补 TypeScript。
4. 只有当图鉴、编辑器或配置面板变成复杂应用时，才评估 React/Vue。