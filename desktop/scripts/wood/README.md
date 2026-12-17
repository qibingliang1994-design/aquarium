# 沉木与苔藓资产

```bash
python scripts/wood/build.py                       # 从原件重建全部（在 desktop/ 下运行）
python scripts/wood/build.py --only wood_fallen    # 只重做一件；moss = 苔藓并重算全部撒布点
python scripts/wood/measure.py                     # 只量连续性与通道，不过则非零退出
```

需要 Blender 5.3（路径在 `common.py`，可用环境变量 `BLENDER` 覆盖）、Python 3.11+、numpy、Pillow。原件是 [Poly Haven](https://polyhaven.com) CC0，清单在 `sources.json`，按 md5 校验。中间产物在 `.tmp/wood/cache`，可删。

## 做法

1. **表皮卷**（`rolls_cast.py` `rolls.py`）：沿扫描枝干的中轴从外向内打射线，展开成“沿枝 × 绕枝”的反照率、高度、粗糙度、AO。高度的低频取扫描几何，高频由扫描法线在频域积分。旁枝洞和锯痕用同卷别处的真实木纹补，几种卷用最小误差切缝拼成长卷。
2. **骨架**（`pieces.py`）：根和枝是同一股木头，从根梢进树干、再从枝梢出去，几股拧在一起就是树干。分叉是股与股分开，没有“接上去”的枝。
3. **隐式融合**（`field.py` `solid.py` `mesh_bl.py`）：每股是带扫描起伏的曲线管，指数平滑并成一体，体素取面后减到中模。急弯处约束弯曲半径，免得木纹断开。
4. **烘焙**（`bake.py`）：反照率、法线、高度都是三维位置的函数，逐纹素找到真实表面再取值，所以 UV 接缝两侧读到的是同一个点。
5. **倒木**（`fallen_bl.py` `fallen.py`）：直接用 `dead_tree_trunk` 的扫描网格与 UV，沿长轴压短、放粗，重新定色。
6. **苔藓**（`moss.py` `moss_base_bl.py` `moss_base.py`）：`moss_01` 的真实微枝扫描重排图集，组装成 8 个绒簇，同一批微枝密铺俯拍成可平铺底层。

## 产物（`public/assets/models/`）

| 目录 | 内容 |
| --- | --- |
| `wood_*/` | 标准扫描资产格式（含 `hgt.jpg` 与 `_lod`），另有 `<name>_skeleton.json`、`<name>_moss.json`、`moss.jpg` |
| `moss_tuft/` | 8 个网格共用一套 2K 图集，叶片格式（`alb.webp` 带轮廓，`orm.b` = 厚度） |
| `moss_base/` | 可平铺底层 `alb / nor / orm / hgt`，2K，一块 = 40 mm |

- **骨架** `parts[i].spheres = [[x,y,z,r]…]`，模型空间，米。`branches` 是按股分组的中轴，从根到梢。长枝组另有 `base` / `tip`。
- **撒布点** `points[i] = { p, n, q, s, v, w, part }`：位置、法线、四元数 xyzw（簇的 +y 转到法线、+x 转到下坡）、缩放、变体序号、重要度、所属网格。按 `w` 降序，性能不够就从尾部截断。
- **`moss.jpg`** 是沉木 UV 上的苔藓底层覆盖遮罩（1024，1 = 全苔）。先按它把 `moss_base` 混进木头，再在上面撒绒簇，簇脚就不会露出光木头。
- **高度** 沉木三件 `hgt` 满幅 = ±2.8 mm（0.5 为中模表面）。倒木的高度由法线积分得到，只有相对意义。

## 撒布规则

`scatter_bl.py` 对任何符合资产格式的硬景都能跑，石头也行：`blender -b -P scatter_bl.py -- <件名> <点数>`。

权重 = 朝上度 ×（基础 + 凹缝 + 遮蔽）× 细枝剔除 × 入沙剔除 × 斑块噪声：

| 因子 | 取法 |
| --- | --- |
| 朝上度 | `smoothstep(-0.25, 0.60, n.y)`，竖面少，倒挂面没有 |
| 凹缝 | 28 条半球射线里 9 mm 内被挡的加权比例，`smoothstep(0.02, 0.20)`，权重最高 |
| 遮蔽 | 40 mm 内被挡的比例，`smoothstep(0.08, 0.45)`；超过 0.7 视为全暗，反过来压低 |
| 细枝 | 反向射线量枝粗，4.5 mm 以下不长，12 mm 以上长满 |
| 入沙 | 离底面 4 mm 内不长 |
| 斑块 | 两层噪声，让苔成片而不是均匀撒点 |

取点用泊松圆盘：权重高处间距 4.6 mm，低处 8.8 mm。法线朝上用绒垫，斑块边缘用匍匐，侧面用垂挂。
