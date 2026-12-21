# 桌面鱼种精修指南

目标是在正常观赏距离和播放速度下，一眼能认出鱼种，转身也不出戏。下面记录琉金实作中有效的方法，供独立重建版鱼种复用。正式验收仍按[桌面流程](../desktop/README.md#开发与验收流程)执行。

## 开始一条鱼

1. **选参照。** 找同品系、相近发育阶段的侧面、迎面和转身实拍。侧面定背腹线、尾柄和鳍根，迎面定截面和五官，视频定发力与滑行。只看一张侧照很难判断体宽。记录来源和用途，实拍只供对照。生图样本适合提取鳞纹、鳍条和头瘤沟回，现有样本见 [refs](../desktop/scripts/fish/refs)。
2. **说清最影响辨认的两三处差异。** 例如琉金要看低额后方的背峰、宽腹和长双尾。兰寿要看额冠与双颊连成的肉瘤、平顺的无鳍背弧、下扣尾柄和短双尾。兰寿不需要琉金的高背，锦鲤也不该照搬金鱼的摇摆幅度。
3. **先存改前图。** 选同一缸、同一尾、同机位、同画质和灯光。固定姿态时也锁住摆尾相位、张嘴和胸鳍开度。留一份原模型和图集到独立的 `.tmp/` 目录，重建会覆盖本机资产。默认用纯色看形体，用浅色看鳍边和穿插，用花色看纹理拉伸。

这轮用过的实拍包括[琉金迎面游动](https://kaijugoldfishusa.com/products/kirin-ryukin-3-8-inch-body-260213_ry04)、[红白兰寿侧面](https://kaijugoldfishusa.com/products/red-white-ranchu-3-5-4-inches-1020_01_rc12)和[兰寿转身](https://kaijugoldfishusa.com/products/red-white-ranchu-3-5-in-body-261204_rc09)。短尾琉金可参考迎面动作，尾梢拖曳要另找长尾个体。蓝底商品照可看外轮廓和色斑位置，颜色与曝光回到使用同一套灯光的真实缸再定。

## 一轮只回答一个画面问题

| 看见的破绽 | 先改哪里 | 怎么确认 |
| --- | --- | --- |
| 侧面像，迎面像鸡蛋 | [ornamental.py](../desktop/scripts/fish/ornamental.py) 的背高、腹低、半宽，和 [tropical_studio.py](../desktop/scripts/fish/tropical_studio.py) 的截面。把头、肩、腹分开塑形 | 同看正面、约 30° 和侧面。琉金收背后曾变成尖顶，侧面下颌又出现急弯，三个视角要一起看 |
| 鳃盖像头盔，脸颊平涂 | 让鳃缝只折入脸侧，颊垫和眼眶补片沿同一曲面。先塑出体积，再用 [ornamental_maps.py](../desktop/scripts/fish/ornamental_maps.py) 加浅褶和局部反光 | 看斜面和换气。颊部反光被拉成长条时检查 UV 两轴的实际密度，别直接增加噪声强度 |
| 眼睛像铜环，或眼上多一条眉线 | 先查虹膜外圈与眼周皮肤的前后关系，再调虹膜明暗和角膜曲率。保留暗瞳，让高光来自灯光 | 连续转过正面到侧面，近眼看高光是否滑动，远眼看透明边。琉金移开鼻孔后黑弧仍在，收回穿出眼睑的虹膜才消失 |
| 尾根亮缝、尾层叠成一片 | 查尾柄封口、鳍条起点和透明过渡中心是否对齐。尾柄上翘或下扣时，过渡中心也要跟随尾柄 | 从尾后斜看两侧鳍叶，再看摆尾两端和收尾。静息投影翻折先定位对应鳍条，保留导出自交和翻折检查 |
| 正面下唇到鱼腹有直线 | 对照两种花色和素模。橙红兰寿的腹缝两侧各自采样噪声，刚好落在浅色过渡区，收拢成同一底色后白线消失 | 正面加仰角，兼看下颌和腹中线。修贴图后检查另一花色有没有被误改 |
| 游动像匀速拖行 | 先分辨胸鳍维持姿态、尾柄发力、提速和滑行的先后。看 [world.js](../desktop/src/fish/world.js) 的速度、转弯与姿态，再看 [swim.wgsl.js](../desktop/src/fish/swim.wgsl.js) 的鳍梢滞后 | 同一尾连续看起游、巡游、转向和收尾。琉金发力时头背换侧，滑行收稳。整体姿态由渲染与碰撞共用，避免只在顶点着色器挪动鱼头 |

## 快速回看

在仓库根目录用 PowerShell 跑下面的命令。替换鱼种 ID 和实际所在缸即可。

```powershell
npm.cmd --prefix desktop run assets:fish -- ranchu
npm.cmd --prefix desktop run smoke -- ranchu
npm.cmd --prefix desktop run smoke -- --scene garden --motion
```

调形时先看单鱼，改完一批再看真实缸。只在需要复现具体角度时使用调试页的 [fishShot 和 pin](../desktop/src/fish/pin.js)。例如给桌面版入口加上 `?scene=garden&manual=1`，等加载完成后在控制台运行以下代码。每次从相同的开场状态取图。

```js
__dt.mark() // 新开的手动页只执行一次。后续换角度只调用 showFish。
async function showFish(id, i, angle) {
  __dt.reset()
  await __dt.step(24)
  __dt.fishShot('side', id, { i, fill: 0.64 })
  __dt.pin({ id, i, p: [0, 1.15, 0.45], yaw: Math.PI / 2 + angle * Math.PI / 180,
    cyc: 0.15, amp: 0.21, flap: 0.18, flapAmp: 0.55, open: 0.18, dorsal: 0.7 })
  for (let frame = 200; frame < 210; frame++) __dt.still(frame)
}
await showFish('ranchu', 0, 35)
```

`angle` 取 0、35、90、155 分别看正面、斜面、侧面、尾后。换花色改 `i`。去掉 `manual=1` 后重新加载即可看自由游动。摆拍转角只能判断形体和反光，三帧缩略图也不足以判断节奏、拖影或抖动。

**收尾**　用原机位复查，扫一遍受影响的花色，回到真实缸确认正常距离的改善。共享脚本改动要核对相邻鱼种。记录保留版本、尚能复现的破绽和未验证项。代码冻结后跑 `npm.cmd run check` 和 `npm.cmd --prefix desktop run build`。只有可稳定复现、足以影响观感的回归才值得加定向测试，例如[琉金额顶与腹宽](../tests/desktop-fin-fold.test.js)。
