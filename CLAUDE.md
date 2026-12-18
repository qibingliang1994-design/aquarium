# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Read [AGENTS.md](AGENTS.md) for the shared workflow, handoff notes and verification requirements.

## Project

A "healing" desktop aquarium toy built on Three.js (0.180.0) with plain ES modules and Vite — no UI framework, no TypeScript. Code comments and docs are in Chinese; keep that convention. `DESIGN.md` is the game design doc (roadmap, feature acceptance criteria, design red lines: no quests, no hard economy, no IAP). `ARCHITECTURE.md` is the entry point of the architectural log: its "已落地的进度" section is only an index plus the 10 most recent changes, and the history itself lives per topic in `docs/architecture/NN-*.md`. When landing a structural change, append the entry to the end of the volume matching its main subject (01 渲染与后期 / 02 缸体与外壳与自然水域 / 03 鱼与鱼群 / 04 造景物件 / 05 场景文档与编辑器 / 06 系统与玩法 / 07 UI与交互 / 08 工程化与发布) and add one summary line at the top of "最近 10 条关键变更". That digest stays at ≤10 lines, newest first: each addition drops the oldest, which then lives only in its volume — keep the index from regrowing into a changelog.

`desktop/` is a separate WebGPU + TSL sub-project (`docs/desktop-tank-realism-spec.md`; the nine indoor tanks, natural waters excluded; phases 0–3 landed 2026-12-17, status and open gaps in §5.1; the fish rework is Phase 4 in `docs/desktop-fish-realism-spec.md`, progress in its §5.4, pipeline handbook `desktop/scripts/fish/HANDBOOK.md`). It imports pure logic from `src/` but never the other way round; the WebGL app stays the shipped product. Start from [desktop/README.md](desktop/README.md). Verify it with `python -X utf8 desktop/tools/check.py quick|full|perf` (see the workflow table there): exit 1 means a *new* failure; known structural exceptions live in `desktop/tools/waivers.json` and are re-checked against raw data on every run (`--strict` = original all-green rule). Never loosen a clause threshold to get green.

## Commands

```bash
npm run dev       # Vite dev server
npm run build     # production build → dist/ (base './', target es2022, fully offline)
npm run preview   # serve dist/
npm run serve     # node _serve.cjs → http://127.0.0.1:8791/, serves raw source with no-cache headers
npm run icons     # regenerate PWA icons into public/icons/ (pure Node, scripts/gen-icons.mjs)
npm run lint      # ESLint (correctness rules only; eslint.config.js)
npm run typecheck # tsc -p jsconfig.json — only files with `// @ts-check` are checked
npm test          # Vitest, tests/**/*.test.js, Node environment
npx vitest run tests/care.test.js -t "离线"   # single file / single test by name
npm run check     # lint + typecheck + test + build
```

`docs/架构迁移与Agent交接.md` records the 2026-12 architecture migration (phases 0–9) and its constraints: keep Three.js 0.180.0, Vite, native DOM, offline support, species ids/order, scene ids and storage keys; don't mix behavior tuning, directory moves and visual upgrades in one change.

## CI, hooks, toolchain

- Remote: `gitee`. `.github/workflows/pages.yml` (for a GitHub mirror; push to `main` or manual dispatch) runs a `check` job (`npm ci` → lint → typecheck → `npm test`), then `build` (`npm ci` && `npm run build`) and `deploy` of `dist/` to GitHub Pages. Day-to-day verification is local: `npm run check` plus the browser.
- A git pre-commit hook in `.githooks/pre-commit` runs lint → typecheck → test; `npm install` enables it via the `prepare` script (`core.hooksPath=.githooks`). Skip once with `git commit --no-verify`.
- Node: `.nvmrc` pins 24.12.0; `package.json` `engines` is `^22.12.0 || ^24.0.0 || >=26.0.0` (vitest's requirement); the workflow installs the `.nvmrc` version, and `tests/toolchain.test.js` checks that it satisfies both `engines` and vitest's own range.
- No formatter on purpose: the code uses a dense, shader-like style; don't mass-reformat files. ESLint enforces no unused vars, no empty `catch`, `prefer-const`, `eqeqeq` (smart).
- Type coverage: every tracked `src/**/*.js` carries `// @ts-check` + JSDoc (`jsconfig.json` keeps `checkJs: false`; the headers opt everything in). The header must be the **first line** — placed after an `import` it is silently ignored (that is how `school.js` went unchecked until migration phase 5). `@types/three` (matching the three version) and `@types/chai` are installed — without `@types/three`, checking pulls three's own JS sources and explodes. Tests and `scripts/` are not type-checked. When annotating: `f(/** @type {X} */ x)` is the correct param form; never write `[x=default]` for a plain default param (that is destructuring) and never double-wrap an already-parenthesized param list.
- `tests/import-cycles.test.js` forbids static import cycles inside `src/` and any `systems/` / `entities/` / `scenes/` → `ui/` import.

## Tests

Unit tests (`tests/*.test.js`, 53 files / 374 cases at migration phase 9) cover pure logic only: utils, care, driftwood geometry, item reach, `Feeder`, fish pose baking, static merging, opaque sort, caustic waves, AO tiers, scene documents / store / presets, undo history, fish identity / steering / body axis, photo-fish gait, habits, backup, quality, tank bounds, weather, sky keys, reflection tiers, shadow fit — plus the migration guards:

- data safety: `backup-import`, `readonly` (zero writes from a read-only window), `readonly-version` (a newer-version scene save keeps care read-only too), `scene-switch` (failed persist stays on the old scene), `sw-cache` (service worker only touches its own caches), `arrival` (milestone fish at most once, recoverable);
- desktop tools: `desktop-tools` also runs the Python unit tests in `desktop/tools/test_tools.py` (cache keys, quiet guard, waivers, exit codes; skipped when Python is missing);
- structure: `import-cycles`, `toolchain`, `catalog` (19 species ids/order frozen, 22 GLBs audited), `model-fallback`, `fish-runtime`, `edit-session`, `frame-clock`, `time-random`;
- behavior baseline: `fish-sim` and `school-trajectory` hash 900 steps of every fish against `tests/fixtures/school-trajectory.json`. The fixture was recorded before the School split — never re-record it to make a refactor pass; a deliberate behavior change re-records it in its own commit;
- rendering without WebGL: `post-chain` (real passes + a drawing-free renderer, read/write audit incl. a negative case) and `shader-anchors` (every `onBeforeCompile` anchor still matches three's chunks), using `tests/fixtures/shader-env.js` (canvas/document stubs, fake renderer).

Browser globals are stubbed per test with `vi.stubGlobal` (`localStorage`, `addEventListener`, `document`) — vitest restores them between tests, so stub in `beforeEach`. Three.js geometry/material construction works in Node; modules that need a real canvas or WebGL (`fish/textures.js`, caustic texture generation) stay out of unit tests or go through the shader-env stubs.

Visual and behavioral verification is done by running the app in a browser and using the `window.__aqDebug` hooks ([docs/reference/debug-hooks.md](docs/reference/debug-hooks.md)). `requestAnimationFrame` does not fire in a hidden/background browser page, so the sim only advances while the page is visible (for headless checks, replace `window.requestAnimationFrame` with a `setTimeout` shim and call `__aqDebug.restartLoop()`; this also trips the 6 s auto low-quality fallback). For reproducible runs use `__aqDebug.seed(n)` + `__aqDebug.fixedStep(1/60)` ([docs/回放与固定步长.md](docs/回放与固定步长.md)).

`npm run serve` serves `index.html` and `src/` unbundled; bare `three` imports resolve through the `<script type="importmap">` in `index.html`, which points at the jsDelivr CDN (needs network). Vite ignores that importmap path and bundles the local `three` dependency. If you change the Three.js version, update both `package.json` and the importmap.

## Architecture

`index.html` contains only markup (SVG icon sprite, HUD, dock, settings popover, fish card, encyclopedia, help, scene picker, editor chrome, loading overlay) plus one module entry, `src/main.js`. Styles live in `src/ui/styles/` and are linked from `index.html`. `main.js` is the composition root: it calls factory functions, wires DOM interaction, owns settings persistence and runs the render loop. Modules receive dependencies as explicit parameters rather than importing shared mutable state.

Module map (one line each — the details live in `docs/reference/`):

| Area | Modules |
|---|---|
| Frame timing & randomness | `systems/time-source.js` (`delta` / `fix` / `release`) → `systems/frame-clock.js` (camera `dt`, sim `simDt` ≤ 0.05 s, pause, FPS window); `systems/random.js` `random()` = seedable sim RNG; care / light timer / turbidity stay on `Date.now()` |
| World & rendering | `scene/setup.js` (renderer, camera, controls, lights); `scene/post-chain.js` (composer + per-frame stages: reflect → caustics → shadow tick → scaled scene + GTAO/FXAA → tank-lens water pass → bloom → grading; `FRAME_STAGES` declares reads/writes); `scene/render-audit.js`; `scene/daynight.js`, `scene/sky-dome.js`, `scene/water-reflect.js`, `scene/caustics*.js` |
| Tank | `scene/tank-dims.js` (`TANK`), `scene/tank.js` (sand height field, water, backdrop), `scene/tank-shells.js` / `natural-shells.js`, `scenes/tank-bounds.js` `boundsFor(id)` (single source for swim/place/feed/click bounds) |
| Fish | `entities/fish/catalog.js` (`FISH_IDS` from `SPECIES` order, `FISH_MAX`, `MODEL_FILES`, load plan, editor options), `species.js`, `species-meta.js`, `species-models.js`, `late-models.js`, `fish-sim.js` (`FishSim`, pure) + `school.js` facade + `school-views.js` / `school-view-procedural.js`; shading in `fish/` |
| Scene session | `scenes/scene-doc.js` (`sanitizeDoc`), `scene-store.js`, `scene-runtime.js` (diff orchestration), `fish-runtime.js` (schools + care lifecycle), `scene-env.js` (clipping, shell, theme), `scene-switch.js` (fade → persist → rebuild → precompile → reveal; failure-safe), `catalog.js` + `items/*` (decor builders) |
| Editor | `editor/edit-session.js` (draft, history, preview, save/cancel — pure) + `editor/scene-editor.js` (pointer / keyboard / panel shell) |
| Systems | `systems/` effects, feeder, sound, care, arrival, quality + quality-effects (incl. shadow tick), weather, ambience, lure, write-lock, light-timer, turbidity |
| UI | `ui/` fish card, settings panel, tank input, photo mode, scene picker, encyclopedia, backup |
| Offline | `public/sw.js` (cache names scoped `aquarium:<scope>:<version>`; only its own caches are read or deleted), `public/manifest.webmanifest` |

Invariants that bite:

- `scene-runtime` mutates the shared `obstacles` and `schools` arrays **in place**; other modules hold those references.
- `School` never imports game state; tank-wide behavior is another field on the per-frame `ctx`. A new per-fish feature lives in `FishSim` and must work with every view (photo, VAT, legacy skinned, procedural).
- Shadows: `renderer.shadowMap.autoUpdate=false`; `quality-effects` `shadowTick(rawDt)`, called from `chain.render`, sets `needsUpdate` at the tier's `shadowHz` (30 Hz before the first tier, then 60→8 by level) and resizes the shadow map (2048 on the top two tiers).
- Never sample a render target you are writing (feedback loop = black screen; `post-chain.test.js` audits it). Glass and the water surface keep `depthWrite:false`. Any NaN/Inf pixel gets smeared by bloom into black rectangles — guard `Math.pow` on values that can dip below 0.
- `Material.clone()` does not copy `onBeforeCompile`; `injectSurfaceDetail` goes after `injectCaustics`; don't `#include <tonemapping_pars_fragment>` in the grading shader.
- GLB fish blend `swim` / `fast` / `bite` by setting weights every frame — no `crossFadeTo` / `fadeIn`.
- localStorage has no cross-key transactions: the scene document is the commit point for milestone fish; a read-only window (`write-lock.js`) and an in-progress backup import (`suspendWrites`) must not write anything.

Adding a species = GLB in `public/fish-models/species/` (+ README row) + `MODEL_FILES` and `FISH_MAX` in `entities/fish/catalog.js` + `SPECIES` + `SPECIES_META` (`entities/fish/species-meta.js`) + `ECOLOGY` (`entities/fish/ecology.js`) + (skeletal models only) a palette in `fish/glb-style.js` + accent color (`--sp`) in `panels.css` / `encyclopedia.css` / `editor.css`. `FISH_IDS` is derived from `SPECIES` order; unit tests check coverage and order. Adding an item type = builder + `BUILDERS` entry + `ITEM_META` entry.

Reference (moved out of this file in migration phase 9; keep them current when the code changes):

- [docs/reference/modules.md](docs/reference/modules.md) — renderer, tank and shells, day/night and sky, systems, settings UI, post chain passes, caustics.
- [docs/reference/fish-pipeline.md](docs/reference/fish-pipeline.md) — species data, GLB / photo-skinned / VAT pipelines, `School` / `FishSim`, photo-fish build scripts, adding a species.
- [docs/reference/scenes-editor.md](docs/reference/scenes-editor.md) — scene documents, store, item builders and placement limits, runtime diffing, scene switching, edit session.
- [docs/reference/main-loop.md](docs/reference/main-loop.md) — frame timing, per-frame `ctx`, milestones, settings keys, write lock, shadows, auto quality, camera tilt, photo mode.
- [docs/reference/debug-hooks.md](docs/reference/debug-hooks.md) — `window.__aqReady` and every `window.__aqDebug` hook.
- [docs/reference/nano-banana.md](docs/reference/nano-banana.md) — AI image generation/editing: Nano Banana 3 only, only through agy-gemini-app via `node scripts/nano-banana.mjs` (user requirement; quota is plentiful), parameters, the fish back/belly prompt template, and how to register outputs.
- [docs/回放与固定步长.md](docs/回放与固定步长.md) — seeded replay, fixed step (evaluated, not implemented); [docs/源素材清单.md](docs/源素材清单.md) — where the source assets for every shipped model live, panda scripts, Blender version.
