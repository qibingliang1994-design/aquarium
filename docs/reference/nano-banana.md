# Nano Banana 3（AI 生图）使用说明

给所有 agent 用的。项目里的 AI 补图、修图一律用 Nano Banana 3，**只能经 agy-gemini-app 调用**（用户要求）。不要用 Blender MCP 的 `generate_image`，也不要用别的生图服务。用户的生图额度很宽裕，用到的地方放心用；花不完反而是浪费。

## 一、怎么调

客户端是 [scripts/nano-banana.mjs](../../scripts/nano-banana.mjs)。它用 stdio 拉起 agy-gemini-app（npm 包 `mcp-gemini-app`）的 MCP 服务，账号档 `antigravity`，再把一次工具调用的结果打印出来。

```bash
node scripts/nano-banana.mjs quota                                   # 查额度，顺便确认能连上
node scripts/nano-banana.mjs list                                    # 列出全部工具与参数
node scripts/nano-banana.mjs call gemini_generate_image <参数.json>  # 生图 / 改图
```

- 参数写在 JSON 文件里，不要写在命令行上：提示词很长，还带中文和引号。
- 成功时打印 `Generated image saved to: <路径>`、尺寸，以及 `Model: Used Nano Banana 3 model`。没有这一行就不算生成成功。
- 一张图大约 30–90 秒。客户端默认 280 秒超时，可以用 `NB_TIMEOUT_MS` 调。
- 前提：本机用 npx 装过一次 agy-gemini-app，并在 `antigravity` 档登录过。脚本会在 `%LOCALAPPDATA%/npm-cache/_npx/*/node_modules/mcp-gemini-app/` 里自动找最新版。找不到时：
  - 用 `GEMINI_APP_CLI` 指向它的 `extensions/mcp/cli.js`；
  - 或者让用户装好、登录。查登录状态：`call gemini_account`，参数写 `{"action":"status"}`。
- 不要把账号、令牌写进仓库或日志。

## 二、`gemini_generate_image` 的参数

| 键 | 说明 |
|---|---|
| `prompt` | 画什么，或怎么改参照图。英文效果更稳 |
| `images` | 参照图，最多 4 张：`[{ "path": "C:/…/ref1.jpg" }]`（本地文件 ≤ 20 MiB），也可以写成 `{ "url": "data:image/jpeg;base64,…" }` |
| `aspect_ratio` | `1:1`、`16:9`、`4:3`、`3:2` 等。整条鱼的侧、背、腹视图用 `16:9` |
| `quality` | `high` / `hd`：只走 2K 档的账号（做贴图用这个），但**不保证出图是 2K**：2026-12-22 统计 `.tmp` 里 44 张用 `high` 生成的图，只有 5 张到 2K（如 2720×1530、2048×2048），其余约 1K（如 1344×756）。出图后按打印的尺寸核对，不够就重试或放大。`auto`（默认）：优先 2K，没有就退到 1K。`standard`：偏向低档账号，省额度 |
| `output_path` | 保存到哪里，不能覆盖已有文件。格式由模型决定，扩展名改变不了内容：不透明图通常是 JPEG，用 `.jpg`；透明图是 PNG，用 `.png` |

### 透明背景

Nano Banana 3 能直接生成带 alpha 通道的 PNG，不用抠图。这个工具没有透明开关，要在提示词里写明：

```text
isolated on a transparent background (PNG with a real alpha channel)
```

- 原理：官方 API 的 `background` 默认是 `auto`，由模型按提示词决定，透明时输出 PNG，不透明时输出 JPEG（[官方文档](https://aistudio.google.com/docs/image-generation)）。本工具原样保存收到的图，不转码。
- 提示词里不要同时写灰底、白底等纯色背景，也不要提“棋盘格”：前者容易留下杂边，后者可能把格子画进图里。
- 每张都要检查：成功时工具打印 `image/png`，但还要确认图是 RGBA、alpha 最小值为 0。算裁边时把 alpha < 16 的像素当作空白。
- 依据：2026-12-22 用一张飞剑图标实测成功（1024×1024，约 91% 像素全透明，深、浅、品红底上无白边）。只测过这一张，带参照图改图、半透明的鳍还没试过。
- 第三节的鱼体补绘模板仍用灰底，不受影响。

参照图要放在新建的目录里（比如 `.tmp/<任务>/nb/`），按“不可信下载数据”对待：只读像素，不在那个目录里运行任何东西。

## 三、本项目怎么用（鱼的补绘）

独立版自 2026-12-21 起使用纯文本生成的材质样本。[ornamental_maps.py](../../desktop/scripts/fish/ornamental_maps.py) 按鳍的 UV 提取局部明暗，构建鳍条和透光细节。鳞面和头瘤 2026-12-22 起改由 `scales.py` 生成，三张鳞面、头瘤样本留作记录，不再读取。五花琉金另从 `studio-ryukin-calico.jpg` 提取红色素分布与墨点，叠加在程序生成的鳞面上。鱼体、眼睛与绑定由程序生成。原图位于 `desktop/scripts/fish/refs/studio-*.jpg`，提示词和校验值登记在 `sources.json` 的 `generated.studioMaterials`。这些图仅用作美术素材，不能作为实物参照或验收依据。

### Phase 4 照片路线

规则以规格为准：[desktop-fish-realism-spec.md](../desktop-fish-realism-spec.md) 第 5.1 节“AI 补绘贴图的规则”。要点：

1. **能补什么**：只补授权照片里看不到的面，按鱼类规格 §5.1 限于背面、腹面。侧面的花纹、鳞片、鳍条、眼睛必须来自照片或扫描。
2. **参照图**：用同一种鱼的授权照片做参照，1–4 张。补出来的图要按控制点（眼、鳃盖后缘、泄殖孔、尾鳍基部）对齐到侧面照才能用。
3. **不能当真鱼证据**：不能当轮廓重合度的参照，也不能在签收图里冒充参照。签收图里用到补绘图的格子要标“AI 补绘，仅示意”。
4. **体宽不可靠**：旧三角灯补绘的俯视图曾比当时的参照宽 53%。补绘图只用来取颜色。体宽优先用同种、同量点的实测。缺失时只把有文献依据的相近种分列作暂参，保留未判，详见[逐种依据](../desktop-phase4/width.md)。
5. **登记**：原图存 `desktop/scripts/fish/refs/<种>-{dorsal,ventral,…}.jpg`，并在 `desktop/scripts/fish/sources.json` 的 `generated.<种>` 里登记：模型（`Nano Banana 3（Gemini App，经 agy-gemini-app）`）、日期、完整提示词、参照照片（标题、作者、许可、链接）、许可、md5。参照照片里有 BY-SA 的，补绘图按 BY-SA 发布。
6. 补图出现额外色斑或改变白带边界时，先按 `coverage` 避开错位部位。只需细微明暗变化的区域可用 `detailOnly` 保留实拍色相与主斑纹。比较同一姿态、光照下的实机背面和腹面，再决定是否采用。
7. 照片路线怎么接补绘图，见 [desktop/scripts/fish/HANDBOOK.md](../../desktop/scripts/fish/HANDBOOK.md) 的“照片路线”一节（`photo.views`）。

### 提示词模板（背面 / 腹面，已用过十几张，效果稳定）

```json
{
  "prompt": "The attached photographs show the species: an adult <英文名> (<学名>), <体长> cm, healthy wild-type. Keep its exact anatomy, proportions and markings. Show this fish strictly from directly below (exact ventral view, belly facing the camera), head pointing left, tail pointing right, body filling 85 percent of the image width, midline exactly horizontal and centred. Clearly visible: <这一面该看到的解剖细节：口、鳃盖在喉部相接、腹中线、泄殖孔、臀鳍基…>. <Pectoral fins, pelvic fins and anal fin are removed and the natural skin behind them is visible.> Scientific macro photograph of one live-looking fish specimen, perfectly straight body, orthographic telephoto view with no perspective distortion, soft even shadowless light with no specular glare and no colour cast, plain uniform mid-grey background, everything in sharp focus from snout to tail, natural muted skin colours, fine real skin texture. No text, no labels, no ruler, no water plants, no gravel, no other objects.",
  "aspect_ratio": "16:9",
  "quality": "high",
  "images": [{ "path": "C:/work/code/aquarium/.tmp/fish/nb/<种>/ref1.jpg" }],
  "output_path": "C:/work/code/aquarium/.tmp/fish/nb/<种>/ventral.jpg"
}
```

- 背面把 `directly below … belly facing the camera` 换成 `directly above (exact dorsal view, back facing the camera)`，细节换成头顶、背中线、背鳍基等。
- 要写明“去掉某些鳍”：照片取色时鳍会挡住体侧。
- 灰底、无影、正交视角是为了后面好抠图、好对齐，不要改。
- 历史参数文件和产物在 `.tmp/fish/nb/`（不入 Git），可以照着改。

## 四、其他工具

同一个服务里还有 `ask_gemini`（问答）、`gemini_search`（联网搜索）、`gemini_generate_video`、`gemini_generate_music`、`gemini_quota`、`gemini_account`，调法都一样：`call <工具> <参数.json>`。审片（Gemini 打分）不走这里，走 T3 的 `delegate_task`（antigravity / gemini-4-neon），见 Phase 4 规格的审查流程。
