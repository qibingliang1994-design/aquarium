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
| [渲染与后期](docs/architecture/01-渲染与后期.md) | 着色器注入与焦散、后期链（水体合成 / 景深 / 泛光 / 调色）、画质阶梯与渲染尺度、灯光与画面质感、逐版本性能实测 | 30 |
| [缸体与外壳与自然水域](docs/architecture/02-缸体与外壳与自然水域.md) | TANK 尺寸与沙床、玻璃缸外壳款式、自然水域地形与水体边界、阳光与天空反射、底砂与沙面颗粒 | 7 |
| [鱼与鱼群](docs/architecture/03-鱼与鱼群.md) | 程序化鱼体与着色、GLB / 锦鲤模型接入与优化、Boids 转向与鱼群网格、个体身份与行为修正 | 23 |
| [造景物件](docs/architecture/04-造景物件.md) | 岩石 / 沉木 / 水草 / 珊瑚 / 园林与致敬水景素材的几何与材质贴图、材质共享与合批 | 13 |
| [场景文档与编辑器](docs/architecture/05-场景文档与编辑器.md) | scene-doc 结构与存档版本、预设与播种、机位与构图参数、造景编辑器、放置边界与钳制 | 7 |
| [系统与玩法](docs/architecture/06-系统与玩法.md) | 饲养 care 与亲密度里程碑、逗鱼光点、存档备份与健壮性、常识 / 生态标签 | 10 |
| [UI与交互](docs/architecture/07-UI与交互.md) | 图鉴与识鱼卡、Dock 与设置面板、界面重组、多窗口单写者与交互小修 | 7 |
| [工程化与发布](docs/architecture/08-工程化与发布.md) | 模块拆分与入口收敛、Vite 构建链、ESLint / Vitest / 类型检查、PWA 与 CI 部署 | 11 |

检索方式：先按上表主题定位分册，再在分册内按版本号（如 `v2.2.1`）或文件 / 模块名（如 `water-pass.js`）搜索。新增条目按上表归类追加到对应分册。

### 最近 10 条关键变更（新 → 旧）

1. **架构迁移收尾 · 可回放与工具链**（迁移阶段 2 / 8 / 9）：`scene/tank-dims.js` 打断导入环、src 全量 `@ts-check`、Node 24.12.0；`systems/random.js` 可设种子、`systems/time-source.js` 可钉固定步长（宣传片改用它）；CLAUDE.md 改正 CI / 类型 / 阴影说明，细节下沉 `docs/reference/`。→ [工程化与发布](docs/architecture/08-工程化与发布.md)
2. **会话、编辑与后期链拆分**（迁移阶段 4 / 6 / 7）：`scene-runtime` 只做差量编排，鱼群与饲养归 `fish-runtime`、外壳与裁剪归 `scene-env`；后期链与帧内阶段收进 `scene/post-chain.js` 并有读写审计；造景草稿 / 历史 / 保存取消独立为 `editor/edit-session.js`。→ [场景文档与编辑器](docs/architecture/05-场景文档与编辑器.md)、[渲染与后期](docs/architecture/01-渲染与后期.md)
3. **物种目录与 School 拆分**（迁移阶段 3 / 5）：`entities/fish/catalog.js` 统一 ID / 上限 / 模型清单，迟到模型作用于当前场景全部物种；`School` 拆为纯模拟 `FishSim` + 四种视图，900 步基准轨迹逐位一致，换模型不中断习性。→ [鱼与鱼群](docs/architecture/03-鱼与鱼群.md)
4. **存档数据风险修复**（迁移阶段 1）：导入备份期间挂起常规写入、只读窗口零写入、切景写盘失败停在原场景、里程碑发鱼以场景文档为提交点（可恢复且最多一次）、Service Worker 只管自己的缓存。→ [系统与玩法](docs/architecture/06-系统与玩法.md)、[工程化与发布](docs/architecture/08-工程化与发布.md)
5. **照片皮鱼逼真部位生成与微质感增强**：新增 `fish/fish-parts.js` 为 6 种海鱼生成 3D 凸起玻璃体眼球（接入眼动/看镜头），为全部 18 种照片鱼增加非对称鳃盖呼吸与鳃裂阴影、体表覆瓦鳞微法线/菲涅尔虹彩及放射状鳍条骨架，提供 `fishRealism(0/1)` 同机位对比开关。→ [鱼与鱼群](docs/architecture/03-鱼与鱼群.md)
6. **礁缸海鱼重做：照片皮 + 横向胸鳍 / 腹鳍**：`scripts/photo-fish/` 把照片里的胸鳍 / 腹鳍剪进图集条，做成左右各一片绕鳍基张开的活动鳍（`_FIN` 4/5 + `_PIV`，沿用照片鱼划水着色器）；狮子鱼、鹦鹉鱼下架，换上黄高鳍刺尾鱼 / 蓝倒吊 / 镰鱼，旧存档按 `RETIRED_FISH` 迁移。→ [鱼与鱼群](docs/architecture/03-鱼与鱼群.md)
7. **照片生成照片皮海鱼**（试点公子小丑）：`scripts/photo-fish/` 把一张侧面照片抠图摆正、身体鼓成椭圆截面、鳍为中面薄片，无头 Blender 导出与 aquarium-editor 同格式的 glb；经典缸鱼群改为全淡水照片鱼，海水鱼只留礁缸。→ [鱼与鱼群](docs/architecture/03-鱼与鱼群.md)
8. **低模海鱼与照片鱼统一画风**：Quaternius 海鱼加覆瓦状鱼鳞（体长轴由 `fish/body-axis.js` 自动求，屏幕导数凹凸、远处淡出）与低频斑驳，白色与水膜收到照片鱼的量级；两类鱼的鳍都改用 `injectTranslucency` 逆光透光。→ [鱼与鱼群](docs/architecture/03-鱼与鱼群.md)
9. **悬浮颗粒写实化**：`MarineSnow` 改为更细更多的屑（亚像素按面积降透明度、小点画实心），按视深前亮后淡、越深越暗、夜里暗下，焦散亮线扫过时闪一下（顶点阶段查焦散图，`#define CAU_VERTEX`）。→ [渲染与后期](docs/architecture/01-渲染与后期.md)
10. **下行光程吸收**：tank-lens pass 对水体内的命中点按"水面到该点的深度"再做一次吸收（与视线吸收同一 σ，倍率 0.9），越深越暗、越偏青，上层鱼仍暖、底砂与石脚略冷，整缸有了纵深。→ [渲染与后期](docs/architecture/01-渲染与后期.md)

## 后续拆分顺序

1. 把当前入口拆成 `src/main.js`、`scene/`、`entities/fish/`、`entities/flora/`、`entities/scenery/`、`systems/` 和 `ui/`。
2. ~~将鱼、水草、石头、沉木都统一为可创建/销毁的场景实体~~（v1.8 已完成造景部分：`scenes/catalog.js`；鱼的资源注册表已在架构迁移阶段 3 完成：`entities/fish/catalog.js`）。
3. ~~引入 Vite 开发/构建脚本，保留现有静态服务作为兼容入口~~（已完成）；后续视需要补 TypeScript。
4. 只有当图鉴、编辑器或配置面板变成复杂应用时，才评估 React/Vue。