# 参考：调试钩子 window.__aqDebug

> 迁移阶段 9（2026-12-12）从 CLAUDE.md 下沉。正文保留原英文措辞，只改了迁移后已过时的模块位置与调度说明；CLAUDE.md 只留摘要与链接。新增或改动模块时同步更新本页。

`window.__aqReady` becomes true after the first rendered frame. `window.__aqDebug` (defined in `src/debug.js`) exposes test helpers: `composer`, `schools`, `cameraObj` (raw objects for profiling scripts), `vatCheck(si, phase)`, `time`, `pellets()`, `pelletCount`, `excite`, `night`, `modelStatus`, `pickAt(x,y)`, `tpFish`, `posOf`, `velOf`, `restState`, `restP`, `snapTo`, `projectFish`, `hide`, identity/bond hooks `nameOf`, `personaOf`, `bond`, `addFish`, photo-fish hooks `gaitOf(si, ii)` and `habitOf(si, ii, t?)` (cling/breath state; pass `t=0` to trigger now), quality hooks `quality()`, `qualityForce(lv)`, rendering hooks `haze(on, k?, max?)`, `dof(on, k?)`, `setNight(k)` (pins day/night and disables the cycle for this run), `clockAt('21:50')` (turns on "follow local time" for this run with the clock pinned to that time; `clockAt(null)` restores real time and turns it off), `turbidity()` / `kickTurbid(s)` (start-up water clarity), `mixNote()` (current tank's mixing tip), `daysOf(si, ii)` (days in tank), `bloom(on)`, `leafTr(k?)` (leaf translucency strength), `mossShells(level)` (moss shell count by tier table), `ao(k?, params?)` (AO strength 0 = off; params `uRadius` / `uPower` / `uMaxPx` / `uThin`), `lightAtt(k?)` (downwelling light absorption multiplier, 0 = off), `caustics(layer?)` (read back the caustic map: mean ≈ 1, dark fraction, peak), `scene()`, `look(pos,tgt)` (place the camera), play hooks `play(on)`, `playState()`, `playAt(x,y,z)` (place the lure without a pointer), `nibbles(0)` (fish-nibble counter; pass 0 to reset), scene hooks `schoolIds()`, `sceneId()`, `scenes()`, `switchScene(id)`, `itemCount()`, `itemPool()` (count and bytes of retired slow items kept in memory, `item-pool.js`), `obstacleCount()`, `air()`, `projectItem(id)`, `editor()` (its `.debug` drives add/select/rotate/undo…), and `renderer` / `loopFrame` / `restartLoop()` (restart the three animation loop when rAF stalled in a hidden page — patch `window.requestAnimationFrame` to a setTimeout shim first). Indices are `(schoolIndex, fishIndex)` where `schoolIndex` counts only the species present in the current scene, in `SPECIES` order — check `schoolIds()` first. Extend this object when adding behavior that needs automated verification.

Added during the architecture migration (see `src/debug.js` for the full, current list — several older hooks such as `satiety` / `setSatiety`, `feed`, `tapGlass`, `setWeather`, `paused`, `perf`, `programs` were never listed here):

- `seed(n)` / `seed(null)` — seed / unseed the simulation RNG (`systems/random.js`); returns whether it is seeded.
- `fixedStep(dt)` / `fixedStep(null)` — pin the frame interval / return to the wall clock; returns the step or `null`.
- `renderAudit()` — run one frame through `scene/render-audit.js`: target sequence, self-read violations, programs that failed to link.
- `glbLoaded()` — species whose original GLB has arrived (first-visit samples do not count). `await mediaIdle()` — resolves when every queued model and texture has finished; wait for it before screenshots, otherwise the shot may still show samples.
- `drift(on)` — enable / disable the idle camera float for this run; returns `{ enabled, off }`. Turn it off for same-camera screenshots taken after 7 idle seconds.
- 暂停，或图鉴、“我的水景”打开着，且画面静止时主循环不重画，模拟时间也不走（`paused()` 只反映暂停按钮，对话框打开时仍是 `false`）。`loopFrame()` / `renderAudit()` 每次调用都真画一帧；改了状态后等 rAF 也会自动重画（所有钩子都落在画面输入里）。停渲时画布没有新内容，`toDataURL` / `drawImage` 前先调 `loopFrame()`；`perf()` 返回上一完整帧的统计。
- `careObj` — the current scene's care object (drive a milestone, check that the arrival persisted).
- `editor().debug.session` — the `edit-session` instance behind the editor.

## 桌面版调试接口补充（`desktop/src/debug.js` · `window.__dt`）

除 [desktop/README.md](../../desktop/README.md#常驻页面) 已列出的接口外，像素级排障可使用：

- `await __dt.inspectPixel(x, y, { labels=false, includeHidden=false, maxHits=16 })`：
  - `rayHits`：沿该像素视线穿透的 `tank` / `exterior` / `image`（折射代理）物件列表（含 `name`、`entityId`、`visible`、`distance`、`point`、`instanceId`）；`includeHidden: true` 时包含隐藏物体。
  - `channels`：该像素处 `gAlb`、`gNor`、`gMat`、`direct`、`indirect`、`comp`、`face` 的可读浮点读数（自动解码 Float16）。
  - `gbuffer`（传 `{ labels: true }` 时）：重画一次 G-buffer 标签并读回该像素最终赢得深度测试的对象标签、实体 ID 与精确世界坐标（读完自动 `pipe.cut()` 防污染后续帧）。
