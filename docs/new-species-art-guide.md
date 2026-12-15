# 新增鱼类美术资产规范与避坑清单

> 本文档沉淀自本项目对 `panda`（熊猫鼠）、`ember`（喷火灯）及全量 18 种照片皮鱼的多角度实机审查与三批次修复实战，供后续新增鱼类物种（照片皮鱼为主，兼顾骨骼动画鱼与通用后期渲染）时逐项对照执行，避免同类建模拆分、尾柄法线、贴图接缝与水体折射问题复发。
>
> **相关文档索引**：
> - 管线与模块架构总览：[`docs/reference/fish-pipeline.md`](./reference/fish-pipeline.md)
> - 历史全缸普查与修复台账：[`docs/fish-art-issues.md`](./fish-art-issues.md)

---

## 一、新增物种代码与资源接入速查

新增物种时，资源放置与代码注册需满足以下位置约束：

1. **模型文件与来源登记**：
   - 将导出后的 `.glb` 放入 `public/fish-models/species/`（如 `species-<id>.glb` 或 `species-<id>-photo.glb`）。
   - 同步在 `public/fish-models/species/README.md` 补充来源与许可记录（`tests/catalog.test.js` 会校验每个 GLB 与 `README.md` 的对应关系）。
2. **数据与目录注册**：
   - [`src/entities/fish/catalog.js`](../src/entities/fish/catalog.js)：在 `MODEL_FILES` 中注册 `id -> 文件名`（加载器实际读取 `MODEL_FILES`，而非 `SPECIES` 里的 `glb` 字段），并配置 `FISH_MAX` 上限；`FISH_IDS` 按 `SPECIES` 顺序派生。
   - [`src/entities/fish/species.js`](../src/entities/fish/species.js)：在 `SPECIES` 中补充尺寸（`L`、`H`）、游动速度/水层（`band`）、Boids 权重及行为标志（如 `pectSwim`、`burst`、`bottomRest`、`hug`、`cling`、`breathe`）。
   - [`src/entities/fish/species-meta.js`](../src/entities/fish/species-meta.js)：补充 `SPECIES_META`（中文名、拉丁学名、水域、体型、习性、食性）。
   - [`src/entities/fish/ecology.js`](../src/entities/fish/ecology.js)：补充 `ECOLOGY`（水质/温度/捕食关系，单测会检查覆盖率）。
   - 图鉴/面板/编辑器样式（`panels.css`、`encyclopedia.css`、`editor.css`）：补充物种 `--sp` 主题强调色。
   - 门禁测试：[`tests/catalog.test.js`](../tests/catalog.test.js) 冻结了物种 ID 及其顺序，新增或调整时需同步检查该测试。
3. **两类资产路径区分**：
   - **照片皮鱼（Photo-skinned，默认首选）**：网格带有 `userData.swim`、`attribute _fin` 与 `attribute _piv`，由 [`src/entities/fish/species-models.js`](../src/entities/fish/species-models.js) 的 `photoSource()` 识别，交由 [`src/fish/photo-fish.js`](../src/fish/photo-fish.js) 与 [`src/fish/fish-parts.js`](../src/fish/fish-parts.js) 在 GPU 顶点着色器驱动摆动与部位折叠；模型在米制下朝向 **`+X`**，且 `_piv` 采用 Blender Z-up 坐标系。
   - **骨骼动画鱼（VAT 烘焙）**：无 `photoSource()` 特征的骨骼 GLB 走 `bakeFishPose()` + `VatFish` GPU 实例化蒙皮，并需在 `src/fish/glb-style.js` 配置材质 `PALETTES`（若保留自带贴图如锦鲤 `koi`，则仅收敛过强的高光）。

---

## 二、建模与部位拆分避坑（几何 & `_fin`）

### 2.1 拆分鱼鳍后严禁残留"双鳍"

- **现象**：从正面、侧面或斜侧观察时，鱼鳍摆动后露出底层一模一样的静止纸片或贴图轮廓，出现"一只位置有两片鳍"的穿帮。
- **双维度铁律**：
  1. **几何层**：凡已拆分为独立摆动部位（如 `part 4` 胸鳍、`part 5` 腹鳍、`part 2` 臀鳍、`part 1` 脂鳍/背鳍）的鱼鳍，**严禁在 `z = 0` 中央平面保留重复的 2D 纸片鳍面**（历史返工案例：`rummy`、`harlequin`、`neon`、`panda`、`oto` 的 `c6`）。
  2. **贴图层**：主体（`part 0`）表面**不得保留已被拆走鱼鳍的颜色印记或描边残影**（历史返工案例：`ember` 胸鳍/臀鳍残留，`mandarin`、`ytang`、`clown` 胸鳍及黑边残影）。

### 2.2 部位 ID（`_fin.x`）逐连通域核查

`_fin` 属性为 `(part, weight, foldAngle)`，其中 `part`（`_fin.x` 四舍五入）约定如下：

| `part` ID | 部位 | 动画语义 |
| --- | --- | --- |
| `0` | 躯干（`body`） | 仅随主干波浪与转向弧弯曲 |
| `1` | 背鳍 / 脂鳍（`dorsal`） | 背部折叠/展开（`foldAngle`） |
| `2` | 臀鳍（`anal`） | 腹部后侧折叠/展开 |
| `3` | 尾鳍（`tail`） | 随尾端高幅摆尾推进 |
| `4` | 胸鳍（`pectoral`） | 绕 `_piv` 做左右划水摆动 |
| `5` | 腹鳍（`pelvic`） | 绕 `_piv` 做开合伸展 |
| `6` | 眼球（`eye`） | 眼球微动与注视相机 |
| `7` | 鳃（`gill`） | 鳃部呼吸 |

- **避坑**：GLB 导出前必须按**三角面连通域**逐个检查 `part` 分配、顶点数及空间位置。例如 `neon` 的脂鳍连通域 `c8` 曾被错标为 `part 3`（尾鳍），导致脂鳍脱离背脊跟随尾鳍大幅甩动，修正为 `part 1` 后才恢复正常。

### 2.3 清理离体碎块与微小残片

- **现象**：原图抠图或布尔/手动拆分时，在颌下、胸底或鳍边产生几顶点大小的孤立浮空网格。
- **典型案例**：`mandarin` 颌下悬浮的 4 顶点残片 `c1`、`ember` 胸底多余残鳍 `c7`。
- **规范**：导出脚本必须统计每个连通域的顶点数、空间坐标均值及所在 `z` 平面，对 `< 10` 顶点的孤立微碎块、多余胸底残片与与独立部位重合的 `z = 0` 纸片予以坍缩或删除。

### 2.4 躯干轮廓与独立鳍根衔接

- **现象**：抠分躯干与独立臀鳍/背鳍时，若躯干多边形 `bodyPolyTex` 在鳍根处向外误切，会在体表形成与独立鳍片（如 `ember` 臀鳍 `c5`）错位的鼓包或缝隙。
- **规范**：`scripts/photo-fish/<id>.json` 中的 `bodyPolyTex`（或建模躯干蒙版）必须贴紧真实肌肉轮廓边界；若需独立驱动某枚鳍片，应在剥离前先把躯干下缘收平并平滑过渡，再让独立鳍片上提贴合嵌入体表。

### 2.5 横向侧鳍（`part 4` / `part 5`）悬空离体

- **根因**：全缸普查发现，原始照片皮鱼的胸鳍最小 `|z|`（`p4MinZ`）普遍比躯干最大半宽 `bodyMaxZ` 还大 `+46% ~ +119%`（如 `panda` `+46%`、`neon` `+57%`、`ember` `+119%`），导致俯视与正视下侧鳍完全漂浮于鱼身外侧。
- **建模规范**：制作侧鳍时，鳍根（`weight = 0`）应**嵌入体表约 15%~20%**，使 `p4MinZ < bodyMaxZ`，避免游动转弯与划水时鳍根露缝。
- **运行时兜底机制（[`src/fish/fish-parts.js`](../src/fish/fish-parts.js#L413-L464)）**：
  - `enhancePhotoGeometry()` 在加载时会按 `(part ∈ {4, 5}, side = sign(z))` 统计鳍根 `minAbsZ` 与对应体表半宽 `bodyZ`；
  - 若 `minAbsZ > bodyZ * 0.90`，自动内收 `shift = minAbsZ - bodyZ * 0.80`，并按 Blender Z-up 与着色器轴向映射（shader 中 `piv.z = -_piv.y`）同步更新 `_piv.y` 且保持 `sign(-_piv.y) === side`；
  - [`tests/fish-parts.test.js`](../tests/fish-parts.test.js) 会对受检模型校验 `p4MinZ < bodyMaxZ`，但**源资产仍应自行嵌入体表**，不可依赖极端的运行时大位移修正（位移过大易拉偏斜鳍根角）。

---

## 三、尾柄与尾鳍衔接专项规范（3D 收口 & 法线陷阱）

`ember`、`rummy`、`harlequin`、`neon`、`panda`、`oto`、`guppy` 等多轮实机微距暴露出尾柄衔接是最容易穿帮的部位，新增物种须严格遵守以下三条结构与法线规则。

### 3.1 杜绝尾柄平口断层与俯视 U 形凹口

- **现象**：
  - **侧视/斜后平口断层**：3D 躯干（`part 0`）在尾柄末圈提前截断且截面较厚（如 `ember` 原端面截面宽且停在 `-0.0052`），与 `z = 0` 薄纸片状尾鳍（`part 3`）之间形成肉眼可见的横截面"切口台阶"。
  - **俯视 U 形凹口**：末端相邻环带（ring）左右侧翼未单调向 `z = 0` 收敛，或个别环出现外翘反勾，导致俯视角度在尾鳍根部凹出 U 形缺口。
- **规范**：
  - 尾柄最后数圈（如 `r2 -> r1 -> r0`）应向尾鳍基部平滑延展并按轮廓逐环渐缩为**闭合水滴尖**（`x` 向尾尖延伸并与尾鳍前缘自然重叠加盖）；
  - 同方位角度的所有侧翼顶点沿 `-x`（向尾尖方向）必须保持 **`|z|` 严格单调递减**，绝不能在前伸收口环处反而更宽。

### 3.2 背脊白色阶梯高光与侧面白带（`z = 0` 中线法线铁律）

这是照片皮鱼着色器与几何清理交互最隐蔽的陷阱，曾引发 `ember` 尾柄背脊锯齿白梯与侧面竖向白带：

- **底层机制（[`src/fish/fish-parts.js`](../src/fish/fish-parts.js#L378-L384) 与 [`tests/fish-parts.test.js`](../tests/fish-parts.test.js)）**：
  - 为了消除正视图头部中线折痕硬棱，`enhancePhotoGeometry()` 对 `part === 0` 且 `|z| < 1e-4`（`0.0001`）的所有顶点强制执行 `nz = 0`，并对 `(nx, ny, 0)` 重新归一化；
  - [`tests/fish-parts.test.js`](../tests/fish-parts.test.js) 强制断言：`|z| < 1e-4` 处 `|nz| < 1e-5`。
- **造成的两类副作用**：
  1. 若直接按线性插值或简单缩窄把尾柄侧面一整圈顶点都压进 `|z| < 1e-4`，这些侧面顶点会被强制置零 `nz`，导致侧面法线突然指向正上方（或纯向后 `-nx`），在水面顶光与菲涅尔反射下形成**刺眼的白色阶梯或竖向亮白带**。
  2. 若给尾尖截面法线赋予过大的向后分量 `-nx`（如端面法线），顶光与相机角度掠过时会放大边缘白光。
- **新增物种铁律**：
  1. **中线阈值严格分层**：尾柄过渡环中，**仅正背脊（top crest）与正腹脊（bottom keel）极少数中线顶点允许落在 `|z| < 1e-4`**；所有左右侧翼（flank）顶点即使在紧邻尾尖的过渡环上，也必须显式钳制在 **`|z| >= 0.000104`**（避开 `< 1e-4` 触发区间），直到最末端封闭单顶点/脊线再归 `0`。
  2. **平滑重算法线**：调整尾柄环位置后，必须用局部曲面平滑公式或邻域加权重新计算过渡环法线，确保与前方躯干环的 `(nx, ny, nz)` 连续过渡，避免突然增大的负 `nx` 或阶梯跳变。

### 3.3 尾柄下缘与尾鳍 C1 光滑衔接

- **现象**：部分鱼类尾鳍下叶前缘与尾柄下腹缘交界处呈直角内凹阶梯（如 `ember` 初版）。
- **规范**：重塑尾柄末端与尾鳍基部曲线时，确保下腹曲线与尾鳍下叶前缘保持 **C1 切线平滑过渡**，且尾鳍前缘顶点略向前伸入尾柄水滴尖包络内，保证大角度摆尾时不撕裂露缝。

---

## 四、贴图、UV 布局与 AI 2K 精修规范

### 4.1 贴图环绕模式与图集分区 Mipmap 隔离（防鱼鳍上下缘细横线）

照片皮鱼鱼鳍上缘或下缘偶现细横线，通常由以下两大纹理采样机制共同导致：

1. **必须设置 `CLAMP_TO_EDGE`（防底边 `v = 1.0` 环绕采出顶部躯干横线）**：
   - glTF 2.0 `sampler` 若省略 `wrapS`/`wrapT`，规范默认为 `REPEAT (10497)`。而淡水鱼贴图顶边（`v = 0`）通常铺满不透明躯干像素（`alpha = 255`），底边（`v = 1.0`）的尾鳍/腹鳍边缘通过双线性过滤与 Mipmap 采样会直接**环绕采到第 0 行躯干颜色**，在鳍外拉出一条与鱼身同色的细横线（如喷火灯尾鳍下缘橙线），同时 `u = 0 ↔ 1` 也会左右互串。
   - **规范**：导出 GLB 时务必将 `samplers` 设为 `"wrapS": 33071, "wrapT": 33071`（`CLAMP_TO_EDGE`，可用 [`scripts/fix-photo-samplers.py`](../scripts/fix-photo-samplers.py) 批量校验与修正）；运行时 [`src/fish/photo-fish.js`](../src/fish/photo-fish.js) 的 `photoSource()` 与 `PhotoFish` 亦会强制覆写 `THREE.ClampToEdgeWrapping`。
2. **上下分区独立 Mipmap 拆分（兼容 `v = 0.75` 与 `v = 0.625` 分界）**：
   - 12 种淡水照片皮鱼分别采用 `v = 0.75`（5 种 2048×2048）或 `v = 0.625`（7 种 2048×1280：`betta`/`gourami`/`guppy`/`oto`/`ram`/`ryukin`/`scalare`）划分上区躯干与下区鱼鳍。如果共用同一条 Mipmap 链，斜掠角（如后侧 3/4 视角）或中远距触发的高层 Mipmap 仍会把上方 `alpha = 255` 躯干像素跨分界线渗入鳍区，造成鱼鳍上缘淡色横线；且曾禁止粗暴清零顶边 5px（`panda` 会断鳍根）。
   - **规范**：[`src/fish/fish-parts.js`](../src/fish/fish-parts.js) 会自动识别 `splitV`（`0.75` / `0.625` 等）并将鳍片 `uv.y` 下限钳制到 `splitV + 0.0015`；同时 [`src/fish/photo-fish.js`](../src/fish/photo-fish.js) 的 `splitPhotoAtlas()` 在运行时物理裁切出独立的躯干贴图与鱼鳍贴图（并对鱼鳍做 3 轮 4-邻域 RGB 溢色后以独立 `DataTexture` 生成各自 Mipmap 链），从物理层彻底阻断跨区渗色。
3. **贴图底边 `2px`（`v = 1.0`）安全淡出**：
   - 配合 `CLAMP_TO_EDGE`，导出前仍必须对贴图最底 2 行执行透明安全淡出（例如 `row[-2] *= 0.5`、`row[-1] = 0`，定量审计 **`bot2A = 0`**），并执行透明区域 RGB **边缘外扩溢色（Edge Bleed）**，防止透明边界混入黑灰底色。

### 4.2 鳍膜补洞与 8-连通域去噪

- **低 Alpha 孔洞**：`alphaTest = 0.28` 下，原生照片半透明鳍膜内部极易出现像素级镂空小洞，须通过形态学闭运算/Alpha 连通修补把鳍膜内部弱透明区提实。
- **孤立微噪点**：对贴图执行 **8-连通域面积过滤**（参考 `upgrade-panda-hd.py` / `upgrade-fish-hd.py`：2K 下剔除面积 `< 80px` 的孤立岛），清除抠图飞点与悬浮白点。

### 4.3 Nano Banana 3 局部去鳍与 2K 高清化规范

使用 Nano Banana 3（`agy-gemini-app_mcp` 的 `gemini_generate_image`）对躯干贴图进行 2K 升级或去除躯干表面残留鱼鳍时，**严禁直接把 AI 生成图整张硬替换原贴图**，必须执行以下管线：

1. **几何配准对齐**：AI 输出可能存在轻微缩放或平移偏移，必须先遮罩掉待修区域、基于静态纯净躯干像素做缩放 + 平移网格搜索配准，要求静态躯干归一化互相关 **`NCC >= 0.96`**（本次批次实测均达到 `0.9634 ~ 0.9993`）。
2. **局部羽化融合与边界冗余**：
   - 仅在前景 Alpha 蒙版内用局部矩形框（如 `pect_box`）+ 宽羽化边（`feather = 20..26 px`）将 AI 清理后的干净鳞片/花纹回填到原贴图。
   - **边界覆盖警示**：局部盒必须大于鳍印记及其最外圈深色轮廓弧线。例如 `clown`（公子小丑）第一、二白条之间带有弯曲黑色胸鳍描边，初版 `pect_box` 过窄切到了黑弧边缘，扩大至 `(560, 1110, 380, 1080)`（`feather = 26`）后才完全消除残痕。
3. **重算透明区溢色**：每次贴图色彩/Alpha 改动后，必须重新执行边缘外扩溢色与底边 2px `bot2A = 0` 检查。

### 4.4 浅色背脊强顶光过曝控制

- 像 `panda` 这类奶油白/浅色背脊鱼种，在顶部强灯光与俯视视角下容易过曝发白冲淡 2K 纹理，需对背脊高光带（如 `lum > 0.65`）温和收敛约 `10% ~ 12%` 亮度。

---

## 五、水体折射与微距渲染注意事项

即使单条鱼 GLB 与贴图完全合格，放入鱼缸水体后仍可能在特定视角触发后期折射重影，新增物种（尤其是近水面换气的 `breathe` 物种与贴玻璃啃藻的 `cling` 物种）务必重点验证以下机制：

1. **禁止依赖 `tDepth(vUv)` 计算折射偏移（[`src/scene/water-pass.js`](../src/scene/water-pass.js#L160-L213)）**：
   - 在**俯视水面（`fromTop`）**及**缸外玻璃斜视（`f0 != 1`）**两条折射分支中，绝不能用当前屏幕像素的 `tDepth(vUv)` 反算折射偏移量或做非单调距离回退；否则前景鱼体与深景背景交界处会产生深度跳变，使鱼影撕裂为两条重影或波面折叠。
   - **当前正确做法**：以连续光滑的水体包围盒路径与参考距离计算折射 UV（`refrUv`），**随后再读取 `zR = texture2D(tDepth, refrUv).x` 将世界坐标 `P`、视线距离 `tSc` 与水体出口 `tOut` 同步到偏移后的真实位置**，从而确保光柱散射（`S`）与水体吸收（`T`）严格对齐画面鱼体像素，消除原位暗黑剪影重影。
2. **现有可复用批量工具脚本索引**：
   - 2K 贴图升级 + 低 Alpha 补洞 + 8-连通去噪 + 溢色：[`scripts/upgrade-fish-hd.py`](../scripts/upgrade-fish-hd.py)
   - `ember` 尾柄延展/法线/残鳍综合示范脚本：[`scripts/fix-ember-model.py`](../scripts/fix-ember-model.py)
   - 淡水精细鱼种分拆与尾柄水滴收口：[`scripts/fix-freshwater-splits.py`](../scripts/fix-freshwater-splits.py)
   - 海水珊瑚鱼局部 AI 融合与浮片清理：[`scripts/fix-marine-splits.py`](../scripts/fix-marine-splits.py)
   - 传统淡水/金鱼底边淡出与尾柄法线补齐：[`scripts/fix-legacy-freshwater.py`](../scripts/fix-legacy-freshwater.py)

---

## 六、新增物种上线前必过验收清单（Checklist）

### 6.1 静态几何与贴图量化自检
- [ ] 所有三角面连通域 `part`（`_fin.x`）语义准确，无错标（如脂鳍误标尾鳍）与孤立 `< 10` 顶点碎块。
- [ ] 已拆分胸/腹/臀/脂鳍的区域，既无 `z = 0` 重叠 2D 纸片鳍，主体贴图上也无残留鳍影与黑边。
- [ ] 侧鳍 `p4MinZ < bodyMaxZ` / `p5MinZ < bodyMaxZ`，且旋转枢轴 `_piv` 与左右侧符号一致。
- [ ] 尾柄末端延展至闭合水滴尖，同环侧翼沿 `-x` 单调收敛，且仅脊线顶点允许 `|z| < 1e-4`、侧翼保持 `|z| >= 0.000104`。
- [ ] 若使用 AI 局部去鳍/高清化，静态躯干配准 `NCC >= 0.96`，对比图左右检视无羽化接缝或残留弧线。
- [ ] 贴图已完成低 Alpha 补洞、8-连通域 `< 80px` 去噪、透明区边缘溢色，底边 2px 透明安全淡出 `bot2A == 0`，且 GLB `samplers` 显式设为 `CLAMP_TO_EDGE (33071)`（[`scripts/fix-photo-samplers.py`](../scripts/fix-photo-samplers.py)）。
- [ ] 上下分区图集经 `enhancePhotoGeometry()` 校验返回正确 `splitV`（`0.75` / `0.625` 等）与安全 `uv.y >= splitV + 0.0015`。

### 6.2 工程测试与构建门禁
- [ ] 运行 `npm run check`（依次执行 `eslint .`、`tsc -p jsconfig.json`、`vitest run` 与 `vite build`），全部零报错通过。
- [ ] 若新增物种 ID 或更改 GLB 文件名，确认 `tests/catalog.test.js`（ID 与 `README.md` 审计）及 `tests/fish-parts.test.js` 全部通过。

### 6.3 实机多视角验收（浏览器）
- [ ] 若测试 Vite 生产预览（`npm run preview -- --port 4173`），先注销 Service Worker 并清理 `caches` 后强制刷新，确保加载到最新 `dist/` 资源。
- [ ] 拉近微距镜头，完整检查以下 **5 个视角**：
  1. **正侧面（左右双侧）**：检查主体是否有残留鳍印记、白边、尾柄阶梯或下缘缺口；
  2. **正上方俯视（尾柄 & 背脊特写）**：检查背脊高光是否过曝、中线是否有锯齿白梯、尾尖是否有 U 形凹口、侧鳍是否悬空；
  3. **正前方正视**：检查头背 `z = 0` 中线是否圆润平滑无竖向硬棱、左右侧鳍是否自然贴体；
  4. **水面上方俯视水面**：检查鱼体在水波折射下是否存在重影或原位暗剪影；
  5. **鱼缸玻璃外斜视**：检查隔着缸壁斜看近景鱼类时是否存在双影。
- [ ] 控制台无报错（`errLog` 为空），且调用 `window.__aqDebug.renderAudit()` 确认 `hits: []`、`badPrograms: []`。
